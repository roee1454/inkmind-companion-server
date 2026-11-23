import { Injectable } from '@nestjs/common';
import { domainError } from '../../common/errors/domain-error.js';
import type { Appointment, Prisma } from '../../generated/prisma/client.js';
import type { CancelledBy } from '../../generated/prisma/enums.js';
import type { AppointmentChange } from '../../infra/events/domain-event.js';
import { EventsService } from '../../infra/events/events.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { Tx } from '../../infra/prisma/tx.js';
import { DepositLedgerService } from './deposit-ledger.service.js';
import { ProjectStageService } from './project-stage.service.js';
import { ensureProject } from './appointment-project.js';
import {
  enqueueGoogleEventDeletion,
  enqueueGoogleSync,
  releaseWaitlistEntries,
} from './appointment-cleanup.js';
import {
  completionNeedsPrice,
  isReschedule,
  statusStamps,
} from './appointment.rules.js';
import type { Attribution } from '../../common/domain/attribution.js';

export type NewAppointment = Omit<
  Prisma.AppointmentUncheckedCreateInput,
  'id' | 'projectId' | 'kind'
> & { projectId?: string | null; kind?: Appointment['kind'] };

export type AppointmentChanges = Omit<
  Prisma.AppointmentUncheckedUpdateInput,
  'id' | 'createdAt' | 'updatedAt'
>;

export interface WriteOptions {
  /** true records the deposit in the ledger, false voids it, undefined leaves it. */
  depositPaid?: boolean;
  /** Overrides who is recorded as having cancelled (staff confirming a cancellation the customer asked for). */
  cancelledBy?: CancelledBy;
  /** The caller moves the customer's conversation itself in the same step, so it must not follow the calendar. */
  conversationHandled?: boolean;
  now?: Date;
}

const needsPrice = () =>
  domainError(
    400,
    'completion_requires_final_price',
    'כדי לסמן סשן כ"הושלם" יש לסגור אותו עם מחיר סופי — כפתור "סגירת סשן" בחלון התור.',
  );

/**
 * The one place an appointment is created, changed or deleted. It carries the rules the PocketBase
 * hooks used to run on every save, inside the caller's transaction: kind and legacy type stay in
 * sync, every appointment has a project of its customer, a status change is stamped and logged
 * with its attribution, a moved appointment is logged as a reschedule, a completed session has its
 * price, the deposit is mirrored into the ledger, and the project's stage follows.
 *
 * Callers run inside `transaction`: once it commits, one `appointment.changed` event tells the app
 * and every subscriber (Google calendar, the customer's conversation, the waitlist), so none of
 * them has to be remembered at each call site.
 */
@Injectable()
export class AppointmentWriter {
  private readonly recorded = new WeakMap<Tx, AppointmentChange[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
    private readonly stage: ProjectStageService,
    private readonly ledger: DepositLedgerService,
  ) {}

  /** The transaction every write of an appointment goes through; publishes what it changed after it commits. */
  async transaction<T>(run: (tx: Tx) => Promise<T>): Promise<T> {
    const changes: AppointmentChange[] = [];
    const result = await this.prisma.$transaction((tx) => {
      this.recorded.set(tx, changes);
      return run(tx);
    });
    for (const change of mergeByAppointment(changes))
      await this.events.appointmentChanged(change);
    return result;
  }

  private record(tx: Tx, change: AppointmentChange): void {
    const changes = this.recorded.get(tx);
    if (!changes)
      throw new Error('appointments are written inside writer.transaction');
    changes.push(change);
  }

  async create(
    tx: Tx,
    input: NewAppointment,
    attribution: Attribution,
    options: WriteOptions = {},
  ): Promise<Appointment> {
    const now = options.now ?? new Date();
    const kind = input.kind ?? 'session';
    const status = input.status ?? 'pending';
    if (
      completionNeedsPrice({
        to: status,
        kind,
        finalPrice: input.finalPrice ?? null,
        chargeWaived: input.chargeWaived ?? false,
      })
    )
      throw needsPrice();

    const projectId = await ensureProject(
      tx,
      {
        customerId: input.customerId,
        projectId: input.projectId ?? null,
        staffId: input.staffId ?? null,
        tattooDescription: input.tattooDescription ?? null,
        kind,
        priceMin: input.priceMin ?? null,
        priceMax: input.priceMax ?? null,
      },
      null,
      null,
    );
    const stamps = statusStamps({
      from: null,
      to: status,
      actor: attribution.actor,
      now,
      current: { confirmedAt: null, cancelledBy: null },
      cancelledBy: options.cancelledBy,
    });
    const created = await tx.appointment.create({
      data: { ...input, status, kind, projectId, ...stamps },
    });
    await this.logStatus(tx, created.id, null, status, attribution);
    await this.ledger.sync(tx, created, options.depositPaid, now);
    await this.stage.refresh(tx, [projectId], attribution, now);
    await enqueueGoogleSync(tx, created, now);
    this.record(tx, {
      before: null,
      after: created,
      by: attribution,
      conversationHandled: options.conversationHandled ?? false,
      now,
    });
    return created;
  }

  async update(
    tx: Tx,
    id: string,
    changes: AppointmentChanges,
    attribution: Attribution,
    options: WriteOptions = {},
  ): Promise<{ before: Appointment; after: Appointment }> {
    const now = options.now ?? new Date();
    // Serialises writers of the same appointment (a double click, two staff, the bot).
    await tx.$queryRaw`SELECT id FROM appointments WHERE id = ${id} FOR UPDATE`;
    const before = await tx.appointment.findUnique({ where: { id } });
    if (!before)
      throw domainError(404, 'appointment_not_found', 'התור לא נמצא.');

    // Callers pass `undefined` for "not given"; it must not overwrite what is stored.
    const given = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    ) as Partial<Appointment>;
    const merged = { ...before, ...given };
    const kind = merged.kind;
    const status = merged.status;
    if (
      status !== before.status &&
      completionNeedsPrice({
        to: status,
        kind,
        finalPrice: merged.finalPrice,
        chargeWaived: merged.chargeWaived,
      })
    )
      throw needsPrice();

    const projectId = await ensureProject(
      tx,
      {
        customerId: merged.customerId,
        projectId: merged.projectId,
        staffId: merged.staffId,
        tattooDescription: merged.tattooDescription,
        kind,
        priceMin: merged.priceMin,
        priceMax: merged.priceMax,
      },
      before,
      id,
    );
    const stamps = statusStamps({
      from: before.status,
      to: status,
      actor: attribution.actor,
      now,
      current: before,
      cancelledBy: options.cancelledBy,
    });
    const after = await tx.appointment.update({
      where: { id },
      data: { ...changes, kind, projectId, ...stamps },
    });

    if (isReschedule(before.startTime, after.startTime))
      await this.logReschedule(tx, before, after, attribution);
    if (before.status !== after.status)
      await this.logStatus(tx, id, before.status, after.status, attribution);
    if (before.status !== 'cancelled' && after.status === 'cancelled')
      await releaseWaitlistEntries(tx, id);
    await this.ledger.sync(tx, after, options.depositPaid, now);
    await this.stage.refresh(
      tx,
      [after.projectId, before.projectId],
      attribution,
      now,
    );
    await enqueueGoogleSync(tx, after, now);
    this.record(tx, {
      before,
      after,
      by: attribution,
      conversationHandled: options.conversationHandled ?? false,
      now,
    });
    return { before, after };
  }

  /** Deletes one appointment with the clean-up its rows need (waitlist, Google event, project stage). */
  async remove(tx: Tx, id: string): Promise<Appointment> {
    const appointment = await tx.appointment.findUnique({ where: { id } });
    if (!appointment)
      throw domainError(404, 'appointment_not_found', 'התור לא נמצא.');
    await this.prepareDelete(tx, [appointment]);
    await tx.appointment.delete({ where: { id } });
    await this.stage.refresh(tx, [appointment.projectId], {
      actor: null,
      reason: 'appointment_deleted',
    });
    return appointment;
  }

  /**
   * The rules of an appointment's deletion, for callers that delete it indirectly (a customer's
   * delete cascades to their appointments in the database, which runs no service code).
   */
  async prepareDelete(tx: Tx, appointments: Appointment[]): Promise<void> {
    for (const appointment of appointments) {
      await releaseWaitlistEntries(tx, appointment.id);
      await enqueueGoogleEventDeletion(tx, appointment);
    }
  }

  private logStatus(
    tx: Tx,
    appointmentId: string,
    from: Appointment['status'] | null,
    to: Appointment['status'],
    attribution: Attribution,
  ) {
    return tx.stateTransition.create({
      data: {
        entity: 'appointments',
        entityId: appointmentId,
        from,
        to,
        actor: attribution.actor,
        reason: attribution.reason || null,
      },
    });
  }

  /**
   * A moved appointment is an event, not a status: it stays pending/confirmed, and the log keeps
   * the old and the new time with whoever moved it.
   */
  private logReschedule(
    tx: Tx,
    before: Appointment,
    after: Appointment,
    attribution: Attribution,
  ) {
    return tx.stateTransition.create({
      data: {
        entity: 'appointments',
        entityId: after.id,
        from: before.status,
        to: after.status,
        actor: attribution.actor,
        reason: attribution.reason
          ? `rescheduled:${attribution.reason}`
          : 'rescheduled',
        meta: {
          from_start: before.startTime.toISOString(),
          to_start: after.startTime.toISOString(),
        },
      },
    });
  }
}

/** One change per appointment: the state it started in, the state it ended in. */
function mergeByAppointment(changes: AppointmentChange[]): AppointmentChange[] {
  const merged = new Map<string, AppointmentChange>();
  for (const change of changes) {
    const first = merged.get(change.after.id);
    merged.set(
      change.after.id,
      first
        ? {
            ...change,
            before: first.before,
            conversationHandled:
              first.conversationHandled && change.conversationHandled,
          }
        : change,
    );
  }
  return [...merged.values()];
}
