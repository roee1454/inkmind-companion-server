import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Appointment, Prisma } from '../../generated/prisma/client.js';
import type { CancelledBy } from '../../generated/prisma/enums.js';
import { WaitlistService } from '../waitlist/waitlist.service.js';
import { DepositLedgerService } from '../payments/deposit-ledger.service.js';
import type { Tx } from '../../platform/prisma/prisma.service.js';
import { recordTransition } from '../../platform/history/history.js';
import { ProjectStageService } from '../projects/stage/stage.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { enqueueOutbox } from '../../platform/outbox/outbox.service.js';
import {
  completionNeedsPrice,
  isReschedule,
  statusStamps,
  vacatesSlot,
} from './appointment.rules.js';
import { type Attribution } from '../../platform/history/attribution.js';
import type { MachineActor } from '../../platform/machines/machine.rules.js';
import { runMachine } from '../../platform/machines/run-machine.js';
import {
  appointmentMachine,
  appointmentMachineState,
  appointmentStatusFor,
  type AppointmentMachineEvent,
  type AppointmentMachineFacts,
} from './machine/machine.rules.js';

export type NewAppointment = Omit<
  Prisma.AppointmentUncheckedCreateInput,
  'id' | 'projectId'
> & { projectId?: string | null };

export type AppointmentChanges = Omit<
  Prisma.AppointmentUncheckedUpdateInput,
  'id' | 'createdAt' | 'updatedAt'
>;

export interface WriteOptions {
  /** true records the deposit in the ledger, false voids it, undefined leaves it. */
  depositPaid?: boolean;
  /** Overrides who is recorded as having cancelled (staff confirming a cancellation the customer asked for). */
  cancelledBy?: CancelledBy;
  now?: Date;
}

const needsPrice = () => domainError('completion_requires_final_price');

/**
 * The one place an appointment is created, changed or deleted. Its rules run on every save, inside
 * the caller's transaction: every appointment has a project of its customer, a status change is
 * stamped and logged with its attribution, a moved appointment is logged as a reschedule, a completed session has its
 * price, the deposit is mirrored into the ledger, and the project's stage follows.
 */
@Injectable()
export class AppointmentWriter {
  constructor(
    private readonly stage: ProjectStageService,
    private readonly projects: ProjectsService,
    private readonly ledger: DepositLedgerService,
    private readonly waitlist: WaitlistService,
    private readonly bus: EventBus,
  ) {}

  async create(
    tx: Tx,
    input: NewAppointment,
    attribution: Attribution,
    options: WriteOptions = {},
  ): Promise<Appointment> {
    const now = options.now ?? new Date();
    const { kind } = input;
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

    const projectId = await this.projects.ensureForAppointment(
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
      data: { ...input, status, projectId, ...stamps },
    });
    await this.logStatus(tx, created.id, null, status, attribution);
    await this.ledger.sync(tx, created, options.depositPaid, now);
    await this.stage.refresh(tx, [projectId], attribution, now);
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
    if (!before) throw domainError('appointment_not_found');

    // Callers pass `undefined` for "not given"; it must not overwrite what is stored.
    const given = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    ) as Partial<Appointment>;
    const merged = { ...before, ...given };
    const { kind } = merged;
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

    const projectId = await this.projects.ensureForAppointment(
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
    const artistChanged = merged.staffId !== before.staffId;
    const after = await tx.appointment.update({
      where: { id },
      data: {
        ...changes,
        projectId,
        ...stamps,
        // The event lives in the previous artist's calendar; the next sync makes one in the new artist's.
        ...(artistChanged && before.googleEventId
          ? { googleEventId: null, googleSyncStatus: null }
          : {}),
        // Being late, and the question whether they arrived, are about the start it had.
        ...(isReschedule(before.startTime, merged.startTime)
          ? { lateNoticeAt: null, arrivalAskedAt: null }
          : {}),
      },
    });

    if (artistChanged) {
      await this.enqueueGoogleEventDeletion(tx, before);
      await this.logArtistChange(tx, before, after, attribution);
    }
    if (isReschedule(before.startTime, after.startTime))
      await this.logReschedule(tx, before, after, attribution);
    if (before.status !== after.status)
      await this.logStatus(tx, id, before.status, after.status, attribution);
    await this.ledger.sync(tx, after, options.depositPaid, now);
    await this.stage.refresh(
      tx,
      [after.projectId, before.projectId],
      attribution,
      now,
    );
    return { before, after };
  }

  /** Deletes one appointment with the clean-up its rows need (waitlist, Google event, project stage). */
  async remove(tx: Tx, id: string): Promise<Appointment> {
    const appointment = await tx.appointment.findUnique({ where: { id } });
    if (!appointment) throw domainError('appointment_not_found');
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
      await this.waitlist.releaseFor(tx, appointment.id);
      await this.enqueueGoogleEventDeletion(tx, appointment);
    }
  }

  /**
   * By the time the worker runs the appointment row is gone, or names another artist, so everything
   * the Google delete needs is snapshotted into the payload now.
   */
  private async enqueueGoogleEventDeletion(
    tx: Tx,
    appointment: Pick<Appointment, 'id' | 'googleEventId' | 'staffId'>,
  ): Promise<void> {
    if (!appointment.googleEventId || !appointment.staffId) return;
    await enqueueOutbox(tx, 'gcal_delete_event', {
      appointmentId: appointment.id,
      staffId: appointment.staffId,
      googleEventId: appointment.googleEventId,
    });
  }

  /** For the caller to run once its transaction has committed: Google sync (and any other listener) picks the change up. */
  /**
   * Runs one machine event (docs/bot-spec/02-appointment.md). The state is written through `update`, so
   * stamps, ledger and project stage follow as for any other change.
   */
  async move(
    tx: Tx,
    id: string,
    event: AppointmentMachineEvent,
    facts: AppointmentMachineFacts,
    actor: MachineActor,
    attribution: Attribution,
    changes: AppointmentChanges = {},
  ) {
    await tx.$queryRaw`SELECT id FROM appointments WHERE id = ${id} FOR UPDATE`;
    const row = await tx.appointment.findUnique({ where: { id } });
    if (!row) throw domainError('appointment_not_found');
    const from = appointmentMachineState(row);
    return runMachine(tx, {
      def: appointmentMachine,
      entity: 'appointments',
      row: { id, state: from, version: row.version },
      event,
      facts,
      actor,
      write: async (to) => {
        if (from === to && Object.keys(changes).length === 0) return true;
        const { status, cancelledBy } = appointmentStatusFor(to);
        const version = from === to ? undefined : row.version + 1;
        await this.update(tx, id, { ...changes, status, version }, attribution, { cancelledBy });
        return true;
      },
    });
  }

  announceChanged(appointmentId: string): Promise<void> {
    return this.bus.publish('appointment.changed', { appointmentId });
  }

  /** For the caller to run after staff's own write committed: a confirmation is news for the customer (BC-192). */
  async announceConfirmedByStaff(
    before: Appointment | null,
    after: Appointment,
  ): Promise<void> {
    if (after.status !== 'confirmed' || before?.status === 'confirmed') return;
    await this.bus.publish('appointment.confirmed-by-staff', {
      appointmentId: after.id,
      from: before?.status ?? null,
    });
  }

  /** For the caller to run after its commit when the write may have moved the appointment to another time or artist. */
  async announceVacated(before: Appointment, after: Appointment): Promise<void> {
    if (vacatesSlot(before, after)) await this.announceFreed(before);
  }

  /** For the caller to run after its commit when the write changed the appointment's artist. */
  async announceArtistChanged(
    before: Appointment,
    after: Appointment,
  ): Promise<void> {
    if (before.staffId === after.staffId) return;
    await this.bus.publish('appointment.artist-changed', {
      appointmentId: after.id,
      from: before.staffId,
      to: after.staffId,
    });
  }

  /** The slot an appointment held (`before` is the row before the cancel or the move) is free again. */
  announceFreed(before: Appointment): Promise<void> {
    return this.bus.publish('appointment.slot-freed', {
      appointmentId: before.id,
      staffId: before.staffId,
      startTime: before.startTime,
      durationMinutes: before.durationMinutes || 120,
    });
  }

  private logStatus(
    tx: Tx,
    appointmentId: string,
    from: Appointment['status'] | null,
    to: Appointment['status'],
    attribution: Attribution,
  ) {
    return recordTransition(tx, {
      entity: 'appointments',
      entityId: appointmentId,
      from,
      to,
      actor: attribution.actor,
      reason: attribution.reason || null,
    });
  }

  /** Like a reschedule, a change of artist is an event, not a status: the log keeps who had it and who has it now. */
  private logArtistChange(
    tx: Tx,
    before: Appointment,
    after: Appointment,
    attribution: Attribution,
  ) {
    return recordTransition(tx, {
      entity: 'appointments',
      entityId: after.id,
      from: before.status,
      to: after.status,
      actor: attribution.actor,
      reason: attribution.reason
        ? `artist_changed:${attribution.reason}`
        : 'artist_changed',
      meta: { from_staff: before.staffId, to_staff: after.staffId },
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
    return recordTransition(tx, {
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
    });
  }
}
