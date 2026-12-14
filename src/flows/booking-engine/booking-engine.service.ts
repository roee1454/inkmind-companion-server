import { Injectable } from '@nestjs/common';
import type { StateEntity } from '../../generated/prisma/enums.js';
import { AppointmentWriter, type AppointmentChanges } from '../../domain/appointments/appointment-writer.service.js';
import {
  appointmentMachineState,
  type AppointmentMachineEvent,
} from '../../domain/appointments/machine/machine.rules.js';
import { BookingRequestsService } from '../../domain/booking-requests/booking-requests.service.js';
import type {
  BookingRequestMachineEvent,
  BookingRequestMachineFacts,
} from '../../domain/booking-requests/machine/machine.rules.js';
import { bookingEstimateSchema } from '../../domain/booking-requests/booking-requests.rules.js';
import { HealthFormService } from '../../domain/customers/health/form.service.js';
import { isHealthDeclarationValid } from '../../domain/customers/health/health-declaration.rules.js';
import {
  healthFormMachine,
  type HealthFormMachineEvent,
  type HealthFormMachineFacts,
} from '../../domain/customers/machine/machine.rules.js';
import { DepositService } from '../../domain/payments/deposit/deposit.service.js';
import { depositMachine, type DepositMachineEvent } from '../../domain/payments/machine/machine.rules.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { attribution, type StatusActor } from '../../platform/history/attribution.js';
import { acceptedEvents, type MachineActor, type MachineResult } from '../../platform/machines/machine.rules.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { appointmentFacts, depositFor, reactionsToAppointment } from './booking-engine.rules.js';

/** One move the engine made, with the effects the caller runs after commit (messages, cards, timers). */
export interface EngineStep {
  entity: StateEntity;
  id: string;
  event: string;
  from: string;
  to: string;
  effects: readonly string[];
}

const statusActor = (actor: MachineActor): StatusActor => (actor === 'timer' ? 'system' : actor === 'customer' ? 'bot' : actor);

/**
 * Runs machine events and the reactions between machines (docs/bot-spec) in one transaction. Each
 * entity is written by its own module; the engine only decides which event goes where.
 */
@Injectable()
export class BookingEngineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly requests: BookingRequestsService,
    private readonly writer: AppointmentWriter,
    private readonly forms: HealthFormService,
    private readonly deposits: DepositService,
  ) {}

  /** Opens the transaction; everything `work` dispatches commits together or not at all. */
  async run<T>(work: (tx: Tx, steps: EngineStep[]) => Promise<T>): Promise<{ result: T; steps: EngineStep[] }> {
    const steps: EngineStep[] = [];
    const result = await this.prisma.$transaction((tx) => work(tx, steps));
    return { result, steps };
  }

  async bookingRequest(
    tx: Tx,
    steps: EngineStep[],
    id: string,
    event: BookingRequestMachineEvent,
    facts: BookingRequestMachineFacts,
    actor: MachineActor,
    data: Parameters<BookingRequestsService['move']>[5] = {},
  ) {
    const r = await this.requests.move(tx, id, event, facts, actor, data);
    this.record(steps, 'booking_requests', id, event, r);
    if (r.ok && r.effects.includes('create_held_appointment')) await this.hold(tx, steps, id);
    return r;
  }

  async appointment(
    tx: Tx,
    steps: EngineStep[],
    id: string,
    event: AppointmentMachineEvent,
    actor: MachineActor,
    changes: AppointmentChanges = {},
  ) {
    const facts = await this.factsFor(tx, id);
    const r = await this.writer.move(tx, id, event, facts, actor, attribution(statusActor(actor), event), changes);
    this.record(steps, 'appointments', id, event, r);
    if (!r.ok || r.to === r.from) return r;
    const { deposit, healthForm } = reactionsToAppointment(r.to);
    const d = deposit && (await this.deposits.forAppointment(id, tx));
    if (deposit && d && acceptedEvents(depositMachine, d.state).includes(deposit)) await this.deposit(tx, steps, d.id, deposit, 'system');
    const f = healthForm && (await this.forms.forAppointment(id, tx));
    if (healthForm && f && acceptedEvents(healthFormMachine, f.state).includes(healthForm))
      await this.healthForm(tx, steps, f.id, healthForm, { flagged: f.flagged }, 'system');
    return r;
  }

  async deposit(tx: Tx, steps: EngineStep[], id: string, event: DepositMachineEvent, actor: MachineActor, actorId?: string) {
    const r = await this.deposits.move(tx, id, event, actor, {}, actorId);
    this.record(steps, 'deposits', id, event, r);
    if (r.ok && r.to === 'verified') {
      const { appointmentId } = await tx.deposit.findUniqueOrThrow({ where: { id }, select: { appointmentId: true } });
      await this.confirmIfReady(tx, steps, appointmentId);
    }
    return r;
  }

  async healthForm(
    tx: Tx,
    steps: EngineStep[],
    id: string,
    event: HealthFormMachineEvent,
    facts: HealthFormMachineFacts,
    actor: MachineActor,
    data: Parameters<HealthFormService['move']>[5] = {},
    actorId?: string,
  ) {
    const r = await this.forms.move(tx, id, event, facts, actor, data, actorId);
    this.record(steps, 'health_forms', id, event, r);
    if (!r.ok || r.to === r.from) return r;
    const { appointmentId } = await tx.healthForm.findUniqueOrThrow({ where: { id }, select: { appointmentId: true } });
    if (!appointmentId) return r;
    if (r.to === 'signed') {
      const d = await this.deposits.forAppointment(appointmentId, tx);
      if (d?.state === 'awaiting_form') await this.deposit(tx, steps, d.id, 'form_satisfied', 'system');
      await this.confirmIfReady(tx, steps, appointmentId);
    }
    if (r.to === 'rejected') await this.appointment(tx, steps, appointmentId, 'health_form_rejected', 'system');
    return r;
  }

  /** An approved request becomes a held appointment, with the health form and the deposit it needs. */
  private async hold(tx: Tx, steps: EngineStep[], requestId: string) {
    const request = await tx.bookingRequest.findUniqueOrThrow({ where: { id: requestId }, include: { customer: true } });
    if (!request.kind || !request.proposedStart) throw new Error(`booking request ${requestId} approved without a kind or a slot`);
    const settings = await this.settings.get();
    const estimate = request.estimate === null ? null : bookingEstimateSchema.parse(request.estimate);
    const appointment = await this.writer.create(
      tx,
      {
        customerId: request.customerId,
        staffId: request.staffId,
        kind: request.kind,
        startTime: request.proposedStart,
        durationMinutes: estimate?.durationMinutes ?? null,
        priceMin: estimate?.priceMin ?? null,
        priceMax: estimate?.priceMax ?? null,
        source: 'ai_bot',
        status: 'pending',
      },
      attribution('bot', 'booking_request_approved'),
    );
    await this.requests.attachAppointment(tx, requestId, appointment.id);
    const c = request.customer;
    const formNeeded = !(
      c.healthDeclarationSigned &&
      isHealthDeclarationValid(c.healthDeclarationDate?.toISOString(), settings.healthDeclarationValidityMonths)
    );
    if (formNeeded) await this.forms.create(tx, { customerId: c.id, appointmentId: appointment.id });
    const deposit = depositFor(request.kind, settings, formNeeded);
    if (deposit) await this.deposits.create(tx, { appointmentId: appointment.id, ...deposit });
    steps.push({ entity: 'appointments', id: appointment.id, event: 'created', from: 'held', to: 'held', effects: [] });
    await this.confirmIfReady(tx, steps, appointment.id);
  }

  private async confirmIfReady(tx: Tx, steps: EngineStep[], appointmentId: string) {
    const a = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    if (appointmentMachineState(a) !== 'held') return;
    const facts = await this.factsFor(tx, appointmentId);
    if (facts.requirementsMet) await this.appointment(tx, steps, appointmentId, 'requirements_met', 'system');
  }

  private async factsFor(tx: Tx, appointmentId: string) {
    const [a, form, deposit, settings] = await Promise.all([
      tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } }),
      this.forms.forAppointment(appointmentId, tx),
      this.deposits.forAppointment(appointmentId, tx),
      this.settings.get(),
    ]);
    return appointmentFacts({
      healthForm: form?.state ?? null,
      deposit: deposit?.state ?? null,
      startTime: a.startTime,
      now: new Date(),
      cancellationCutoffHours: settings.cancellationCutoffHours,
      kind: a.kind,
      finalPrice: a.finalPrice,
      chargeWaived: a.chargeWaived,
    });
  }

  private record(steps: EngineStep[], entity: StateEntity, id: string, event: string, r: MachineResult<string, string>) {
    if (r.ok) steps.push({ entity, id, event, from: r.from, to: r.to, effects: r.effects });
  }
}
