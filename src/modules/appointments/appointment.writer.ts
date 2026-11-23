import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import type { Appointment, Prisma } from '../../generated/prisma/client.js';
import type { CancelledBy } from '../../generated/prisma/enums.js';
import { WaitlistService } from '../../domain/waitlist/waitlist.service.js';
import { DepositLedgerService } from '../../domain/payments/deposit-ledger.service.js';
import type { Tx } from '../../platform/prisma/prisma.service.js';
import { recordTransition } from '../../platform/history/history.js';
import { ProjectStageService } from '../../domain/projects/project-stage.service.js';
import { ProjectsService } from '../../domain/projects/projects.service.js';
import { enqueueGoogleEventDeletion } from './appointment-cleanup.js';
import {
  completionNeedsPrice,
  isReschedule,
  statusStamps,
  syncKindAndType,
} from './appointment.rules.js';
import { type Attribution } from '../../platform/history/attribution.js';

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
 */
@Injectable()
export class AppointmentWriter {
  constructor(
    private readonly stage: ProjectStageService,
    private readonly projects: ProjectsService,
    private readonly ledger: DepositLedgerService,
    private readonly waitlist: WaitlistService,
  ) {}

  async create(
    tx: Tx,
    input: NewAppointment,
    attribution: Attribution,
    options: WriteOptions = {},
  ): Promise<Appointment> {
    const now = options.now ?? new Date();
    const { kind, type } = syncKindAndType(
      { kind: input.kind ?? null, type: input.type ?? 'tattoo' },
      null,
    );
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
      data: { ...input, status, kind, type, projectId, ...stamps },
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
    if (!before)
      throw domainError(404, 'appointment_not_found', 'התור לא נמצא.');

    // Callers pass `undefined` for "not given"; it must not overwrite what is stored.
    const given = Object.fromEntries(
      Object.entries(changes).filter(([, value]) => value !== undefined),
    ) as Partial<Appointment>;
    const merged = { ...before, ...given };
    const { kind, type } = syncKindAndType(
      { kind: merged.kind, type: merged.type },
      before,
    );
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
    const after = await tx.appointment.update({
      where: { id },
      data: { ...changes, kind, type, projectId, ...stamps },
    });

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
      await this.waitlist.releaseFor(tx, appointment.id);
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
    return recordTransition(tx, {
      entity: 'appointments',
      entityId: appointmentId,
      from,
      to,
      actor: attribution.actor,
      reason: attribution.reason || null,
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
