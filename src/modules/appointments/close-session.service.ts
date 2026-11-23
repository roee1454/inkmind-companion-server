import { Injectable } from '@nestjs/common';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { EventsService } from '../../platform/events/events.service.js';
import { attribution } from '../../platform/history/attribution.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { ConversationAdvanceService } from '../../domain/conversations/conversation-advance.service.js';
import { kindOf } from '../../domain/conversations/appointment-kind.rules.js';
import { ConversationReconciler } from '../../domain/conversations/conversation-reconciler.service.js';
import { DepositLedgerService } from '../../domain/payments/deposit-ledger.service.js';
import type {
  CloseSessionDto,
  ProjectFinanceDto,
} from '../../domain/payments/payments.dto.js';
import { PaymentsService } from '../../domain/payments/payments.service.js';
import { ProjectsService } from '../../domain/projects/projects.service.js';
import { AppointmentWriter } from './appointment.writer.js';

@Injectable()
export class CloseSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly writer: AppointmentWriter,
    private readonly projects: ProjectsService,
    private readonly ledger: DepositLedgerService,
    private readonly payments: PaymentsService,
    private readonly events: EventsService,
    private readonly advance: ConversationAdvanceService,
    private readonly reconciler: ConversationReconciler,
  ) {}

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

      await this.ledger.recordSessionPayments(
        tx,
        { projectId, appointmentId },
        dto.payments,
        { staffId: actor.id, note: dto.note || null, now },
      );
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
      await this.projects.applySessionClosed(
        tx,
        projectId,
        {
          completesProject: dto.completesProject,
          finalPrice: dto.finalPrice,
          chargeWaived: dto.chargeWaived,
        },
        now,
      );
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
    return this.payments.finance(closed.projectId as string);
  }
}
