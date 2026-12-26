import { Injectable, Logger } from '@nestjs/common';
import { AppointmentWriter, type AppointmentChanges } from '../../domain/appointments/appointment-writer.service.js';
import {
  appointmentMachineState,
  type AppointmentMachineEvent,
  type AppointmentMachineState,
} from '../../domain/appointments/machine/machine.rules.js';
import { BookingRequestsService } from '../../domain/booking-requests/booking-requests.service.js';
import type {
  BookingRequestMachineEvent,
  BookingRequestMachineFacts,
} from '../../domain/booking-requests/machine/machine.rules.js';
import { bookingEstimateSchema, bookingRequestDetailsSchema, CONSULTATION_MINUTES, describeTattoo } from '../../domain/booking-requests/booking-requests.rules.js';
import { CustomerHealthService } from '../../domain/customers/health/health.service.js';
import { HealthFormService } from '../../domain/customers/health/form.service.js';
import { isHealthDeclarationValid } from '../../domain/customers/health/health-declaration.rules.js';
import {
  healthFormMachine,
  type HealthFormMachineEvent,
  type HealthFormMachineFacts,
} from '../../domain/customers/machine/machine.rules.js';
import { DepositService } from '../../domain/payments/deposit/deposit.service.js';
import { MessagesService } from '../../domain/conversations/messages/messages.service.js';
import { DepositLedgerService } from '../../domain/payments/deposit-ledger.service.js';
import { depositMachine, type DepositMachineEvent } from '../../domain/payments/machine/machine.rules.js';
import { SettingsService } from '../../domain/settings/settings.service.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { attribution, type StatusActor } from '../../platform/history/attribution.js';
import { acceptedEvents, type MachineActor, type MachineResult } from '../../platform/machines/machine.rules.js';
import { MachineConflictError } from '../../platform/machines/run-machine.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { ConversationControlService } from '../../domain/conversations/control/control.service.js';
import type { ControlMachineEvent } from '../../domain/conversations/machine/machine.rules.js';
import type { WaitlistMachineEvent } from '../../domain/waitlist/machine/machine.rules.js';
import type { ParkedQuestionMachineEvent } from '../../domain/conversations/parked-questions/machine.rules.js';
import { ParkedQuestionsService, type ParkInput } from '../../domain/conversations/parked-questions/parked-questions.service.js';
import {
  appointmentFacts,
  depositAmountFor,
  SlotTakenMeanwhileError,
  reactionsToAppointment,
  TIMER_FACTS,
  type EngineStep,
} from './booking-engine.rules.js';
import { StaffNotifier } from './staff/notifier.service.js';
import { WaitlistOffers } from './waitlist/offers.service.js';
import { TimerScheduler } from './timers/scheduler.service.js';
import { AFTER_COMPLETION_EVENTS, type TimerJob } from './timers/timer.rules.js';

const statusActor = (actor: MachineActor): StatusActor => (actor === 'timer' ? 'system' : actor === 'customer' ? 'bot' : actor);

/**
 * Runs machine events and the reactions between machines (docs/bot-spec) in one transaction. Each
 * entity is written by its own module; the engine only decides which event goes where.
 */
/** Deposit states that are over: nothing carries to a new appointment. */
const DEPOSIT_FINAL = new Set<string>(depositMachine.final);

/** Tries of one engine transaction when another writer moved the same entity meanwhile. */
const CONFLICT_ATTEMPTS = 3;
/** How a staff decision on a deposit settles the proofs waiting for it in the ledger. */
const PROOF_VERDICT: Partial<Record<DepositMachineEvent, 'verified' | 'rejected' | 'voided'>> = {
  staff_verified: 'verified',
  staff_rejected: 'rejected',
  staff_marked_unrelated: 'voided',
};
/** A proof's receipt is the media route of the customer's message (`TurnService.proof`). */
const RECEIPT_MESSAGE = /^\/v1\/messages\/([^/]+)\/media$/;

@Injectable()
export class BookingEngineService {
  private readonly logger = new Logger(BookingEngineService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly requests: BookingRequestsService,
    private readonly writer: AppointmentWriter,
    private readonly forms: HealthFormService,
    private readonly deposits: DepositService,
    private readonly ledger: DepositLedgerService,
    private readonly messages: MessagesService,
    private readonly control: ConversationControlService,
    private readonly timers: TimerScheduler,
    private readonly notifier: StaffNotifier,
    private readonly offers: WaitlistOffers,
    private readonly customerHealth: CustomerHealthService,
    private readonly bus: EventBus,
    private readonly parked: ParkedQuestionsService,
  ) {}

  /**
   * Opens the transaction; everything `work` dispatches commits together or not at all, then the timers are
   * set. When another writer moved an entity meanwhile (a message and a timer at once, X10), the work runs
   * again from the new state: nothing is overwritten.
   */
  async run<T>(work: (tx: Tx, steps: EngineStep[]) => Promise<T>): Promise<{ result: T; steps: EngineStep[] }> {
    let steps: EngineStep[] = [];
    let result: T;
    for (let attempt = 1; ; attempt++) {
      steps = [];
      try {
        result = await this.prisma.$transaction((tx) => work(tx, steps));
        break;
      } catch (error) {
        if (!(error instanceof MachineConflictError) || attempt >= CONFLICT_ATTEMPTS) throw error;
      }
    }
    // The change is committed: a failure in what follows is logged, so it neither hides the committed result from
    // the caller (the customer's reply) nor stops the next effect.
    await this.afterCommit('timers', () => this.timers.afterCommit(steps));
    await this.afterCommit('notifier', () => this.notifier.afterCommit(steps));
    await this.afterCommit('offers', () => this.offers.tellAfterCommit(steps));
    // The engine writes through the writer without `appointment.changed` (its other listeners would act twice), so the Google event hears it here.
    await this.afterCommit('google', () => this.bus.publish('appointment.engine-moved', { appointmentIds: [...new Set(steps.filter((s) => s.entity === 'appointments').map((s) => s.id))] }));
    return { result, steps };
  }

  private async afterCommit(what: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (error) {
      this.logger.error(`after-commit ${what} failed`, error);
    }
  }

  /** A customer's new booking request, in choosing_kind. */
  async startRequest(tx: Tx, steps: EngineStep[], input: Parameters<BookingRequestsService['start']>[0]) {
    const request = await this.requests.start(input, tx);
    steps.push({ entity: 'booking_requests', id: request.id, event: 'created', from: request.state, to: request.state, effects: [] });
    return request;
  }

  async waitlist(tx: Tx, steps: EngineStep[], id: string, event: WaitlistMachineEvent, actor: MachineActor, slot?: Date, offeredAppointmentId?: string, actorId?: string) {
    return this.offers.move(tx, steps, id, event, actor, slot, offeredAppointmentId, actorId);
  }

  async conversationControl(tx: Tx, steps: EngineStep[], conversationId: string, event: ControlMachineEvent, actor: MachineActor, pausedUntil?: Date, actorId?: string, reason?: string, details?: string) {
    const r = await this.control.move(tx, conversationId, event, actor, pausedUntil, actorId, reason, details);
    this.record(steps, 'conversations', conversationId, event, r);
    return r;
  }

  /**
   * BC-087: a question the bot passed to staff while it carries on. A new one tells staff and starts its reminder;
   * the same topic asked again tells them again, at most once an hour.
   */
  async parkQuestion(tx: Tx, steps: EngineStep[], input: ParkInput) {
    const r = await this.parked.park(tx, input);
    if (r.created) steps.push({ entity: 'parked_questions', id: r.id, event: 'created', from: 'open', to: 'open', effects: ['notify_parked'] });
    else if (r.step) this.record(steps, 'parked_questions', r.id, 'asked_again', r.step);
    return r;
  }

  /** A fired timer, already checked as current: its event as the `timer` actor. */
  private async timer(tx: Tx, steps: EngineStep[], job: TimerJob): Promise<void> {
    // The event was set by `timersFor` for this entity; a wrong one is refused by the machine and logged.
    switch (job.entity) {
      case 'booking_requests':
        await this.bookingRequest(tx, steps, job.id, job.event as BookingRequestMachineEvent, TIMER_FACTS, 'timer');
        return;
      case 'appointments':
        if (AFTER_COMPLETION_EVENTS.includes(job.event)) await this.afterCompletion(tx, steps, job.id, job.event);
        else await this.appointment(tx, steps, job.id, job.event as AppointmentMachineEvent, 'timer', job.event === 'arrival_due' ? { arrivalAskedAt: new Date() } : {});
        return;
      case 'deposits':
        await this.deposit(tx, steps, job.id, job.event as DepositMachineEvent, 'timer');
        return;
      case 'waitlist':
        await this.waitlist(tx, steps, job.id, job.event as WaitlistMachineEvent, 'timer');
        return;
      case 'conversations':
        await this.conversationControl(tx, steps, job.id, job.event as ControlMachineEvent, 'timer');
        return;
      case 'parked_questions':
        this.record(steps, 'parked_questions', job.id, job.event, await this.parked.move(tx, job.id, job.event as ParkedQuestionMachineEvent, 'timer'));
        return;
    }
  }

  /**
   * A22-A25: what a completed session says later; nothing moves. The review request only when the session
   * completed its project; the next session only while the project waits for one and none is booked.
   */
  private async afterCompletion(tx: Tx, steps: EngineStep[], id: string, event: string): Promise<void> {
    const a = await tx.appointment.findUnique({ where: { id }, include: { project: { select: { stage: true } } } });
    if (!a) return;
    const say = (effect: string) => steps.push({ entity: 'appointments', id, event, from: 'completed', to: 'completed', effects: [effect] });
    if (event === 'review_due') {
      if (a.project.stage === 'completed') say('send_review_request');
      return;
    }
    if (a.project.stage === 'completed' || a.project.stage === 'lost') return;
    const booked = await tx.appointment.count({ where: { projectId: a.projectId, status: { in: ['pending', 'confirmed'] }, startTime: { gt: a.startTime } } });
    if (!booked) say('offer_next_session');
  }

  /**
   * Fires a timer: nothing when its target moved on since it was set, a later time when it is not due
   * yet (the customer wrote, the hold was paused, the bot is outside its hours), else its event.
   */
  /** Fires a timer when its entity is still where it was set; `then` gets the steps after commit (to tell the customer). */
  async fire(job: TimerJob, now = new Date(), then?: (steps: EngineStep[]) => Promise<void>): Promise<'stale' | 'rescheduled' | 'fired'> {
    const current = await this.timers.current(job.entity, job.id);
    if (!current || current.state !== job.state || current.version !== job.version) return 'stale';
    if (await this.timers.outdated(job)) return 'stale';
    const later = await this.timers.postponed(job, now);
    if (later) {
      await this.timers.set({ entity: job.entity, id: job.id, event: job.event, state: job.state, at: later.at }, now, later.scheduledAt);
      return 'rescheduled';
    }
    const { steps } = await this.run((tx, steps) => this.timer(tx, steps, job));
    if (then && steps.some((s) => s.from !== s.to || s.effects.length)) await then(steps);
    return 'fired';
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
    if (r.ok && r.to !== r.from && (r.to === 'cancelled' || r.to === 'abandoned')) await this.moveDropped(tx, steps, id);
    return r;
  }

  /**
   * B-63: a held appointment whose move ended with no new slot leaves its deposit behind. It is settled like a
   * cancelled appointment's: a paid deposit goes to staff to refund, forfeit or credit, an unpaid one is void.
   */
  private async moveDropped(tx: Tx, steps: EngineStep[], requestId: string): Promise<void> {
    const { replacesAppointmentId } = await tx.bookingRequest.findUniqueOrThrow({ where: { id: requestId }, select: { replacesAppointmentId: true } });
    if (!replacesAppointmentId) return;
    const old = await tx.appointment.findUnique({ where: { id: replacesAppointmentId } });
    if (!old || appointmentMachineState(old) !== 'moved') return;
    const d = await this.deposits.forAppointment(old.id, tx);
    if (d && acceptedEvents(depositMachine, d.state).includes('appointment_cancelled')) await this.deposit(tx, steps, d.id, 'appointment_cancelled', 'system');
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
    if (r.ok && (r.effects.includes('carry_requirements_to_request') || r.effects.includes('open_reschedule_request'))) await this.reopen(tx, steps, id);
    if (r.ok && r.effects.includes('release_slot')) await this.offers.slotFreed(tx, steps, id);
    if (!r.ok || r.to === r.from) return r;
    await this.reactTo(tx, steps, id, r.to);
    return r;
  }

  /**
   * The deposit and the health form hear where the appointment went. Also run for a move staff made in the
   * app outside the engine (D9, D10); a reaction already heard is not accepted again.
   */
  async reactTo(tx: Tx, steps: EngineStep[], id: string, to: AppointmentMachineState): Promise<void> {
    const { deposit, healthForm } = reactionsToAppointment(to);
    const d = deposit && (await this.deposits.forAppointment(id, tx));
    if (deposit && d && acceptedEvents(depositMachine, d.state).includes(deposit)) await this.deposit(tx, steps, d.id, deposit, 'system');
    const f = healthForm && (await this.forms.forAppointment(id, tx));
    if (healthForm && f && acceptedEvents(healthFormMachine, f.state).includes(healthForm))
      await this.healthForm(tx, steps, f.id, healthForm, { flagged: f.flagged }, 'system');
  }

  async deposit(tx: Tx, steps: EngineStep[], id: string, event: DepositMachineEvent, actor: MachineActor, actorId?: string) {
    const r = await this.deposits.move(tx, id, event, actor, {}, actorId);
    this.record(steps, 'deposits', id, event, r);
    const verdict = r.ok ? PROOF_VERDICT[event] : undefined;
    if (verdict) {
      const receipts = await this.ledger.settleProofs(tx, id, { status: verdict, staffId: actorId, now: new Date() });
      // D8: not a payment: the file is kept on the request the appointment came from, as an inspiration image.
      if (r.ok && r.effects.includes('keep_file_as_reference') && receipts.length) await this.keepAsReference(tx, id, receipts);
    }
    // B-05: the third proof turned down: staff take the conversation.
    if (r.ok && r.effects.includes('hand_to_staff')) {
      const d = await tx.deposit.findUniqueOrThrow({ where: { id }, select: { appointment: { select: { customerId: true } } } });
      await this.toStaff(tx, steps, d.appointment.customerId, actorId);
    }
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
    // H7: staff will talk to the customer, or turned the form down (B-06): the conversation is theirs.
    if (r.ok && (r.effects.includes('hand_to_staff') || r.effects.includes('reject_appointment'))) {
      const { customerId } = await tx.healthForm.findUniqueOrThrow({ where: { id }, select: { customerId: true } });
      await this.toStaff(tx, steps, customerId, actorId);
    }
    if (!r.ok || r.to === r.from) return r;
    const { appointmentId } = await tx.healthForm.findUniqueOrThrow({ where: { id }, select: { appointmentId: true } });
    if (!appointmentId) return r;
    if (r.to === 'signed') {
      // B-03: a flagged form counts for the customer only once staff approved it.
      // B-28: a form filled for someone else the customer booked for does not sign the customer.
      const forOther = (await tx.appointment.findUnique({ where: { id: appointmentId }, select: { participant: true } }))?.participant;
      if (event === 'staff_approved' && !forOther) {
        const form = await tx.healthForm.findUniqueOrThrow({ where: { id }, select: { customerId: true, signedAt: true } });
        await this.customerHealth.markSigned(form.customerId, form.signedAt ?? new Date(), tx);
      }
      const d = await this.deposits.forAppointment(appointmentId, tx);
      if (d?.state === 'awaiting_form') await this.deposit(tx, steps, d.id, 'form_satisfied', 'system');
      await this.confirmIfReady(tx, steps, appointmentId);
    }
    if (r.to === 'rejected') await this.appointment(tx, steps, appointmentId, 'health_form_rejected', 'system');
    return r;
  }

  private async toStaff(tx: Tx, steps: EngineStep[], customerId: string, actorId?: string): Promise<void> {
    const conversation = await tx.conversation.findUnique({ where: { customerId }, select: { id: true, control: true } });
    if (conversation?.control === 'bot') await this.conversationControl(tx, steps, conversation.id, 'staff_took', 'staff', undefined, actorId);
  }

  private async keepAsReference(tx: Tx, depositId: string, receipts: string[]): Promise<void> {
    const { appointmentId } = await tx.deposit.findUniqueOrThrow({ where: { id: depositId }, select: { appointmentId: true } });
    const request = await tx.bookingRequest.findFirst({ where: { appointmentId }, select: { id: true } });
    if (!request) return;
    const ids = receipts.flatMap((u) => RECEIPT_MESSAGE.exec(u)?.slice(1, 2) ?? []);
    const messages = await tx.message.findMany({ where: { id: { in: ids } }, select: { id: true, mediaKey: true } });
    await this.requests.addReferences(tx, request.id, messages.map((m) => m.mediaKey ?? m.id));
    // Not a payment after all: the file is an inspiration picture now, not a receipt.
    await this.messages.categorize(tx, messages.map((m) => m.id), 'inspiration');
  }

  /** An approved request becomes a held appointment, with the health form and the deposit it needs. */
  /** A move to another time opens a request at choosing the slot, tied to the appointment it replaces (A8, A15). */
  private async reopen(tx: Tx, steps: EngineStep[], appointmentId: string) {
    const a = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    const conversation = await tx.conversation.findUnique({ where: { customerId: a.customerId }, select: { id: true } });
    const request = await this.requests.startReplacement(tx, a, conversation?.id ?? null);
    steps.push({ entity: 'booking_requests', id: request.id, event: 'reopened', from: 'choosing_slot', to: 'choosing_slot', effects: ['ask_slot'] });
  }

  private async hold(tx: Tx, steps: EngineStep[], requestId: string) {
    const request = await tx.bookingRequest.findUniqueOrThrow({ where: { id: requestId }, include: { customer: true } });
    if (!request.kind || !request.proposedStart) throw new Error(`booking request ${requestId} approved without a kind or a slot`);
    const settings = await this.settings.get();
    const estimate = request.estimate === null ? null : bookingEstimateSchema.parse(request.estimate);
    // BC-174: a tattoo is booked by its own length and deposit, never by a default.
    if (!estimate && request.kind !== 'consultation') throw new Error(`booking request ${requestId} approved without an estimate`);
    const durationMinutes = estimate?.durationMinutes ?? CONSULTATION_MINUTES;
    if (request.staffId) await this.claimSlot(tx, request.staffId, request.proposedStart, durationMinutes, request.replacesAppointmentId);
    // B-28: a participant's signed declaration lives on their appointment, so a move takes it along.
    const signed = request.participant && request.replacesAppointmentId
      ? await tx.appointment.findFirst({
          where: { id: request.replacesAppointmentId, participant: request.participant, healthDeclarationSigned: true },
          select: { healthDeclarationSigned: true, healthDeclarationDate: true, healthDeclarationUrl: true, healthDeclarationAnswers: true },
        })
      : null;
    const appointment = await this.writer.create(
      tx,
      {
        customerId: request.customerId,
        // R4, A15: the next session or a moved appointment stays in its project.
        projectId: request.projectId,
        staffId: request.staffId,
        kind: request.kind,
        startTime: request.proposedStart,
        durationMinutes,
        priceMin: estimate?.priceMin ?? null,
        priceMax: estimate?.priceMax ?? null,
        ...(await this.artistNotes(tx, request)),
        source: 'ai_bot',
        status: 'pending',
        ...(request.participant ? { participant: request.participant } : {}),
        ...(signed ? { ...signed, healthDeclarationAnswers: signed.healthDeclarationAnswers ?? undefined } : {}),
      },
      attribution('bot', 'booking_request_approved'),
    );
    await this.requests.attachAppointment(tx, requestId, appointment.id);
    await this.offers.attachHeld(tx, request.customerId, appointment.id, request.replacesAppointmentId);
    const c = request.customer;
    // B-28: someone the customer books for fills a form of their own; the customer's signed one does not cover them.
    const formNeeded = request.participant ? !signed : !(
      c.healthDeclarationSigned &&
      isHealthDeclarationValid(c.healthDeclarationDate?.toISOString(), settings.healthDeclarationValidityMonths)
    );
    // B-03: a form still open on the appointment being moved (a flagged one in staff review) moves with it, so the review is not skipped.
    const carriedForm = request.replacesAppointmentId ? await this.forms.carry(tx, request.replacesAppointmentId, appointment.id, request.participant !== null) : false;
    if (formNeeded && !carriedForm) await this.forms.create(tx, { customerId: c.id, appointmentId: appointment.id });
    // A move carries the old deposit as it stands; the old appointment is released only now (A15, A16).
    const carried = request.replacesAppointmentId ? await this.deposits.forAppointment(request.replacesAppointmentId, tx) : null;
    if (carried && !DEPOSIT_FINAL.has(carried.state)) {
      await this.deposits.moveToAppointment(tx, carried.id, appointment.id);
      await this.ledger.moveDepositPayments(tx, carried.id, appointment.id);
    } else {
      const amount = depositAmountFor(request.kind, estimate, settings.depositConsultation);
      if (amount) await this.deposits.create(tx, { appointmentId: appointment.id, amount, state: formNeeded ? 'awaiting_form' : 'required' });
    }
    steps.push({ entity: 'appointments', id: appointment.id, event: 'created', from: 'held', to: 'held', effects: [] });
    if (request.replacesAppointmentId) {
      const old = await tx.appointment.findUnique({ where: { id: request.replacesAppointmentId } });
      const oldState = old && appointmentMachineState(old);
      if (old && (oldState === 'confirmed' || oldState === 'held')) await this.appointment(tx, steps, old.id, 'replacement_confirmed', 'system');
    }
    await this.confirmIfReady(tx, steps, appointment.id);
  }

  /** What the artist reads on the appointment: the tattoo as the customer described it, or all that the moved appointment said. */
  private async artistNotes(tx: Tx, request: { details: unknown; replacesAppointmentId: string | null }) {
    const old = request.replacesAppointmentId
      ? await tx.appointment.findUnique({ where: { id: request.replacesAppointmentId }, select: { tattooDescription: true, notes: true, referenceImages: true } })
      : null;
    if (old) return { ...old, referenceImages: old.referenceImages ?? undefined };
    return { tattooDescription: describeTattoo(bookingRequestDetailsSchema.parse(request.details ?? {})) };
  }

  /**
   * B-14: holds of one artist wait on a transaction lock, so of two customers confirming the same slot at once
   * the second sees the first one's appointment, and its slot is checked again instead of booked twice.
   */
  private async claimSlot(tx: Tx, staffId: string, start: Date, minutes: number, replaces: string | null): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`hold:${staffId}`}))`;
    const length = (m: number | null) => (m ?? CONSULTATION_MINUTES) * 60_000;
    const end = new Date(start.getTime() + length(minutes));
    const nearby = await tx.appointment.findMany({
      where: { staffId, status: { in: ['pending', 'confirmed'] }, startTime: { lt: end, gt: new Date(start.getTime() - 24 * 3_600_000) }, ...(replaces ? { id: { not: replaces } } : {}) },
      select: { startTime: true, durationMinutes: true },
    });
    if (nearby.some((a) => a.startTime.getTime() + length(a.durationMinutes) > start.getTime())) throw new SlotTakenMeanwhileError(start);
  }

  private async confirmIfReady(tx: Tx, steps: EngineStep[], appointmentId: string) {
    const a = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    if (appointmentMachineState(a) !== 'held') return;
    const facts = await this.factsFor(tx, appointmentId);
    if (facts.requirementsMet) await this.appointment(tx, steps, appointmentId, 'requirements_met', 'system');
  }

  private async factsFor(tx: Tx, appointmentId: string) {
    // One after another: a transaction is one connection, and pg queues (and warns about) queries sent on it at
    // once, the warning seen right before the live test hang (G1).
    const a = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId } });
    const form = await this.forms.forAppointment(appointmentId, tx);
    const deposit = await this.deposits.forAppointment(appointmentId, tx);
    const settings = await this.settings.get();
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

  private record(steps: EngineStep[], entity: EngineStep['entity'], id: string, event: string, r: MachineResult<string, string>) {
    if (r.ok) steps.push({ entity, id, event, from: r.from, to: r.to, effects: r.effects });
  }
}
