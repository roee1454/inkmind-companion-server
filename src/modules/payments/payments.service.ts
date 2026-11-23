import { Injectable } from '@nestjs/common';
import { isAdminRole, type AuthUser } from '../../common/auth/auth-user.js';
import { domainError } from '../../common/errors/domain-error.js';
import { ConversationAdvanceService } from '../conversation-state/conversation-advance.service.js';
import { ConversationReconciler } from '../conversation-state/conversation-reconciler.service.js';
import { EventsService } from '../../infra/events/events.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { Payment } from '../../generated/prisma/client.js';
import { kindOf } from '../../common/appointments/appointment-kind.rules.js';
import {
  computeProjectBalance,
  toLedgerAppointment,
  toLedgerPayment,
} from '../projects/project-balance.rules.js';
import { attribution } from '../appointments/appointment.rules.js';
import { AppointmentWriter } from '../appointments/appointment.writer.js';
import { ProjectPolicyService } from '../settings/project-policy/project-policy.service.js';
import { ProjectStageService } from '../projects/project-stage.service.js';
import type { CloseSessionDto, ProjectFinanceDto } from './payments.dto.js';

@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly writer: AppointmentWriter,
    private readonly stage: ProjectStageService,
    private readonly policy: ProjectPolicyService,
    private readonly events: EventsService,
    private readonly advance: ConversationAdvanceService,
    private readonly reconciler: ConversationReconciler,
  ) {}

  async finance(projectId: string): Promise<ProjectFinanceDto> {
    const [project, appointments, payments, policy] = await Promise.all([
      this.prisma.project.findUnique({ where: { id: projectId } }),
      this.prisma.appointment.findMany({
        where: { projectId },
        orderBy: { startTime: 'asc' },
      }),
      this.prisma.payment.findMany({
        where: { projectId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.policy.resolved(),
    ]);
    if (!project)
      throw domainError(404, 'project_not_found', 'הפרויקט לא נמצא.');
    const ledgerAppointments = appointments.map(toLedgerAppointment);
    const ledgerPayments = payments.map(toLedgerPayment);
    return {
      projectId,
      title: project.title ?? '',
      appointments: ledgerAppointments,
      payments: ledgerPayments,
      balance: computeProjectBalance(ledgerAppointments, ledgerPayments),
      quoteMin: project.quoteMin,
      quoteMax: project.quoteMax,
      estimatedSessions: project.estimatedSessions,
      depositApplication: policy.depositApplication,
    };
  }

  /**
   * Closes a tattoo session: records what it cost and what was paid on the spot, and marks it
   * completed, in one transaction, so a session is never left "completed" without its price or with
   * half its payments. Deposits paid earlier are already in the ledger and count towards the balance.
   * The appointment row is locked first, so a double click or two staff closing the same session at
   * once record the payments once: the second finds it already closed.
   */
  async closeSession(
    appointmentId: string,
    dto: CloseSessionDto,
    actor: AuthUser,
    now = new Date(),
  ): Promise<ProjectFinanceDto> {
    const closed = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM appointments WHERE id = ${appointmentId} FOR UPDATE`;
      const appointment = await tx.appointment.findUnique({
        where: { id: appointmentId },
      });
      if (!appointment)
        throw domainError(
          404,
          'appointment_not_found',
          'התור כבר לא קיים. היומן רועננה.',
        );
      if (
        !isAdminRole(actor.role) &&
        appointment.staffId &&
        appointment.staffId !== actor.id
      )
        throw domainError(
          403,
          'forbidden',
          'אין הרשאה לסגור סשן של מקעקע אחר.',
        );
      if (kindOf(appointment) === 'consultation')
        throw domainError(
          400,
          'consultation_not_closable',
          'פגישת ייעוץ לא נסגרת עם מחיר סופי — מסמנים אותה כהושלמה.',
        );
      if (appointment.status === 'completed')
        throw domainError(409, 'session_already_closed', 'הסשן כבר נסגר.');
      if (appointment.status === 'cancelled')
        throw domainError(409, 'session_cancelled', 'אי אפשר לסגור סשן שבוטל.');
      if (!dto.chargeWaived && !(dto.finalPrice && dto.finalPrice > 0))
        throw domainError(
          400,
          'final_price_required',
          'יש להזין מחיר סופי, או לסמן "ללא חיוב".',
        );
      const projectId = appointment.projectId;
      if (!projectId)
        throw domainError(
          409,
          'appointment_without_project',
          'לתור אין פרויקט.',
        );

      for (const payment of dto.payments)
        await tx.payment.create({
          data: {
            projectId,
            appointmentId,
            kind: 'payment',
            method: payment.method,
            amount: payment.amount,
            status: 'verified',
            receivedAt: now,
            verifiedById: actor.id,
            verifiedAt: now,
            note: dto.note || null,
          },
        });
      await this.writer.update(
        tx,
        appointmentId,
        {
          finalPrice: dto.chargeWaived ? 0 : dto.finalPrice,
          chargeWaived: dto.chargeWaived,
          status: 'completed',
        },
        attribution('staff', 'session_closed'),
        { now },
      );

      const project = await tx.project.findUniqueOrThrow({
        where: { id: projectId },
      });
      const noQuoteYet = !project.quoteMin && !project.quoteMax;
      if (
        dto.completesProject ||
        (noQuoteYet && dto.finalPrice && !dto.chargeWaived)
      ) {
        await tx.project.update({
          where: { id: projectId },
          data: {
            completedAt: dto.completesProject ? now : undefined,
            ...(noQuoteYet && dto.finalPrice && !dto.chargeWaived
              ? { quoteMin: dto.finalPrice, quoteMax: dto.finalPrice }
              : {}),
          },
        });
        await this.stage.refresh(
          tx,
          [projectId],
          { actor: 'staff', reason: 'last_session_closed' },
          now,
        );
      }
      return appointment;
    });
    // The customer's conversation advances after a closed session (or stays, if it is about something
    // else) and follows the calendar.
    await this.advance.afterClosedSession(closed, now);
    await this.reconciler.reconcileCustomer(closed.customerId, now);
    this.events.emit({ type: 'appointment.updated', appointmentId });
    this.events.emit({
      type: 'customer.updated',
      customerId: closed.customerId,
    });
    return this.finance(closed.projectId as string);
  }

  /** Returns all payments made across any project owned by the customer. */
  async listForCustomer(customerId: string): Promise<Payment[]> {
    return this.prisma.payment.findMany({
      where: { project: { customerId } },
    });
  }
}
