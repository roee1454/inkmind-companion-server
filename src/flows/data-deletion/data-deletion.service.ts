import { Injectable, Logger } from '@nestjs/common';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { Prisma } from '../../generated/prisma/client.js';
import { recordDeletion } from '../../platform/history/history.js';
import { EventsService } from '../../platform/events/events.service.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import {
  PrismaService,
  type Tx,
} from '../../platform/prisma/prisma.service.js';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { CustomersService } from '../../domain/customers/customers.service.js';
import { AppointmentWriter } from '../../domain/appointments/appointment-writer.service.js';
import type {
  DeleteBlocker,
  DeleteImpactItem,
  DeleteImpactResult,
  DeleteResult,
} from './data-deletion.dto.js';
import { impactCountSql, planDeleteImpact } from './relation-graph.rules.js';
import {
  restrictedBlockers,
  type DeleteCollection,
  type DeleteTarget,
} from './delete-blockers.rules.js';
import { DeleteBlockersService } from './delete-blockers.service.js';
import { DeleteTargetService } from './delete-target.service.js';
import { RelationSchemaService } from './relation-schema.service.js';

/** Bookkeeping tables that never belong in a delete preview. */
const IMPACT_IGNORED_TABLES = ['deletion_log', 'outbox_events'];

/** Thrown inside a delete's transaction to roll it back and answer with a typed blocker. */
class DeleteBlockedError extends Error {
  constructor(readonly blocker: DeleteBlocker) {
    super(blocker.code);
  }
}

/**
 * Deleting rows. Postgres does the actual work in one transaction (cascades from the foreign
 * keys, the appointment rules from `AppointmentWriter`), so this service only decides whether the
 * caller may delete, explains what will happen, and turns a refusal into a typed result.
 * Staff members are deleted through `DELETE /staff/:id` (admin only, keeps the last owner); the
 * preview covers them too.
 */
@Injectable()
export class DataDeletionService {
  private readonly logger = new Logger(DataDeletionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly relations: RelationSchemaService,
    private readonly writer: AppointmentWriter,
    private readonly customers: CustomersService,
    private readonly conversations: ConversationsService,
    private readonly blockers: DeleteBlockersService,
    private readonly targets: DeleteTargetService,
    private readonly events: EventsService,
  ) {}

  async impact(
    target: DeleteTarget,
    actor: AuthUser,
    now = new Date(),
  ): Promise<DeleteImpactResult> {
    const found = await this.targets.find(target);
    if (!found) return { status: 'not_found' };
    if (!this.canDelete(actor, target.collection, found.staffId))
      return { status: 'forbidden' };
    const items = await this.countImpact(this.prisma, target);
    const blockers = await this.blockers.find(
      this.prisma,
      actor,
      target,
      found.role,
      now,
    );
    return {
      status: 'ok',
      label: found.label,
      items,
      blockers: [...blockers, ...restrictedBlockers(items)],
    };
  }

  async delete(
    target: DeleteTarget & {
      collection: 'customers' | 'appointments' | 'conversations';
    },
    actor: AuthUser,
    now = new Date(),
  ): Promise<DeleteResult> {
    const found = await this.targets.find(target);
    if (!found) return { status: 'not_found' };
    if (!this.canDelete(actor, target.collection, found.staffId))
      return { status: 'forbidden' };

    // Checked here for a friendly answer; the same rules run again inside the transaction, which
    // also covers the race where an appointment is booked between this check and the delete.
    const impact = await this.countImpact(this.prisma, target);
    const [blocker] = [
      ...(await this.blockers.find(
        this.prisma,
        actor,
        target,
        found.role,
        now,
      )),
      ...restrictedBlockers(impact),
    ];
    if (blocker) return { status: 'blocked', blocker };

    try {
      await this.prisma.$transaction(async (tx) => {
        await this.remove(tx, target, now);
        await recordDeletion(tx, {
          targetCollection: target.collection,
          targetId: target.id,
          label: found.label,
          actorId: actor.id,
          impact,
        });
      });
    } catch (error) {
      if (error instanceof DeleteBlockedError)
        return { status: 'blocked', blocker: error.blocker };
      if (isForeignKeyViolation(error)) {
        const [restricted] = restrictedBlockers(
          await this.countImpact(this.prisma, target),
        );
        if (restricted) return { status: 'blocked', blocker: restricted };
      }
      throw error;
    }
    // The outbox rows queued above (Google events to remove) are drained now; the runner retries what fails.
    await this.outbox.drain().catch(() => null);
    this.events.emit({ type: 'customer.updated', customerId: target.id });
    return { status: 'deleted', label: found.label };
  }

  private async remove(tx: Tx, target: DeleteTarget, now: Date): Promise<void> {
    if (target.collection === 'appointments') {
      await this.writer.remove(tx, target.id);
    } else if (target.collection === 'customers') {
      const active = await this.blockers.activeAppointments(tx, target.id, now);
      if (active.length > 0)
        throw new DeleteBlockedError({
          code: 'active_appointments',
          appointments: active,
        });
      // The database cascades the customer's appointments away without running service code,
      // so the rules of an appointment's deletion run for each of them first.
      const appointments = await tx.appointment.findMany({
        where: { customerId: target.id },
      });
      await this.writer.prepareDelete(tx, appointments);
      await this.customers.remove(tx, target.id);
    } else if (target.collection === 'conversations') {
      await this.conversations.remove(tx, target.id);
    }
  }

  private canDelete(
    actor: AuthUser,
    collection: DeleteCollection,
    appointmentStaffId: string | null,
  ): boolean {
    if (isAdminRole(actor.role)) return true;
    // Other staff may delete only their own or unassigned appointments.
    return (
      collection === 'appointments' &&
      (!appointmentStaffId || appointmentStaffId === actor.id)
    );
  }

  private async countImpact(
    db: Tx | PrismaService,
    target: DeleteTarget,
  ): Promise<DeleteImpactItem[]> {
    const nodes = planDeleteImpact(
      await this.relations.load(),
      target.collection,
      {
        ignore: IMPACT_IGNORED_TABLES,
      },
    );
    const items = await Promise.all(
      nodes.map(async (node) => {
        const [row] = await db.$queryRawUnsafe<{ count: number }[]>(
          impactCountSql(node),
          target.id,
        );
        return {
          collection: node.table,
          policy: node.policy,
          count: row?.count ?? 0,
        };
      }),
    );
    return items.filter((item) => item.count > 0);
  }
}

const isForeignKeyViolation = (error: unknown): boolean =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2003';
