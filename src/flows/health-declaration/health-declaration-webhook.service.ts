import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { ActiveAppointmentService } from '../../domain/appointments/active-appointment.service.js';
import { AppointmentsService } from '../../domain/appointments/appointments.service.js';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { CustomerHealthService } from '../../domain/customers/health/health.service.js';
import { HealthFormService } from '../../domain/customers/health/form.service.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { extractMedicalAlerts } from './health-alerts.rules.js';
import { toHealthFiling } from './health-filing.rules.js';
import type { NormalizedHealthPayload } from './health-submission.rules.js';

export interface HealthDeclarationResult {
  customerId: string;
  appointmentId: string | null;
  conversationId: string | null;
  flagged: boolean;
}

/**
 * A filed health declaration: stored on the customer and the booking it is for, then handed to the booking
 * engine (`health-form.filed`), which moves the health form and tells the customer (H1-H10).
 */
@Injectable()
export class HealthDeclarationWebhookService {
  constructor(
    private readonly active: ActiveAppointmentService,
    private readonly customers: CustomerHealthService,
    private readonly appointments: AppointmentsService,
    private readonly conversations: ConversationsService,
    private readonly bus: EventBus,
    private readonly forms: HealthFormService,
  ) {}

  async process(payload: NormalizedHealthPayload): Promise<HealthDeclarationResult> {
    const flagged = extractMedicalAlerts({ answers: payload.rawAnswers, medicalNotes: payload.medicalConditions, allergies: payload.allergies }).some(
      (a) => a.severity !== 'info',
    );
    // B-75: the link's form names whose declaration it is and for which appointment, whoever filled it in.
    const form = payload.token ? await this.forms.byToken(payload.token) : null;
    // B-28: the form of someone the customer booked for is kept on that appointment only, so the customer is
    // neither signed nor given another person's medical answers.
    const forParticipant = form?.appointment?.participant != null;
    // B-03: a flagged declaration waits for staff before the customer counts as signed.
    const customer = forParticipant
      ? { id: form.customerId }
      : await this.customers.file({ ...toHealthFiling(payload), flagged, ...(form ? { customerId: form.customerId } : {}) });

    // The link's appointment, else the active booking, else the latest appointment that is not cancelled.
    const appointment = form?.appointmentId ? { id: form.appointmentId } : await this.active.forHealthDeclaration(customer.id);
    if (appointment)
      await this.appointments.recordHealthDeclaration(appointment.id, {
        signedAt: new Date(payload.submittedAt),
        url: payload.formUrl || null,
        answers: payload.rawAnswers as Prisma.InputJsonValue,
      });
    const conversation = await this.conversations.findByCustomer(customer.id);

    await this.bus.publish('health-form.filed', {
      customerId: customer.id,
      token: payload.token ?? null,
      flagged,
      signedAt: new Date(payload.submittedAt),
      answers: payload.rawAnswers,
    });

    return {
      customerId: customer.id,
      appointmentId: appointment?.id ?? null,
      conversationId: conversation?.id ?? null,
      flagged,
    };
  }
}
