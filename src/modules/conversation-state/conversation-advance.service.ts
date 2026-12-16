import { Injectable, Logger } from '@nestjs/common';
import type {
  Appointment,
  Conversation,
} from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { kindOf } from '../appointments/appointment.mapper.js';
import { ConversationStateService } from './conversation-state.service.js';
import type { StateActor } from './conversation-state.rules.js';

/**
 * Where the conversation goes once an appointment is over: a finished consultation reopens booking
 * (WANTS_TO_BOOK; the project stays active, so the tattoo lands in it); a finished session ends the
 * funnel (COMPLETED) once its project is completed, and otherwise waits for the next session
 * (PROJECT_IN_PROGRESS). Nothing moves while the customer still has another upcoming appointment,
 * and only conversations about this appointment are touched: waiting on it (AWAITING_APPOINTMENT), or
 * between sessions of its project (PROJECT_IN_PROGRESS) when closing it completes the project.
 */
export interface ConversationAdvance {
  conversationId: string;
  to: 'WANTS_TO_BOOK' | 'PROJECT_IN_PROGRESS' | 'COMPLETED';
  reason: string;
  /** The project the conversation stays with between sessions (PROJECT_IN_PROGRESS). */
  projectId?: string;
}

type AppointmentRef = Pick<
  Appointment,
  'id' | 'customerId' | 'projectId' | 'kind' | 'type'
>;

/**
 * Anything that moves a conversation because an appointment ended (the lifecycle tick, a manual
 * status change in the calendar, closing a session) goes through here, so it never moves a
 * conversation that is about something else.
 */
@Injectable()
export class ConversationAdvanceService {
  private readonly logger = new Logger(ConversationAdvanceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly machine: ConversationStateService,
  ) {}

  private hasOtherUpcoming(appointment: AppointmentRef, after: Date) {
    return this.prisma.appointment
      .count({
        where: {
          customerId: appointment.customerId,
          id: { not: appointment.id },
          status: { in: ['confirmed', 'pending'] },
          startTime: { gt: after },
        },
      })
      .then((n) => n > 0);
  }

  /**
   * The customer's conversation, if it is waiting for this appointment: in AWAITING_APPOINTMENT, with
   * no other upcoming appointment it could be waiting for instead.
   */
  async findWaitingOn(
    appointment: AppointmentRef,
    upcomingAfter: Date,
  ): Promise<Conversation | null> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: appointment.customerId },
    });
    if (!conversation || conversation.state !== 'AWAITING_APPOINTMENT')
      return null;
    return (await this.hasOtherUpcoming(appointment, upcomingAfter))
      ? null
      : conversation;
  }

  private async isProjectCompleted(projectId: string | null): Promise<boolean> {
    if (!projectId) return true;
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { completedAt: true },
    });
    // An appointment whose project is gone has nothing left to continue.
    return !project || Boolean(project.completedAt);
  }

  async plan(
    appointment: AppointmentRef,
    options: { upcomingAfter: Date; reason: string },
  ): Promise<ConversationAdvance | null> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: appointment.customerId },
    });
    if (!conversation) return null;
    const projectId = appointment.projectId;

    if (conversation.state === 'PROJECT_IN_PROGRESS') {
      // Between sessions of this project: closing a session that completes it ends the funnel.
      if (
        (projectId ?? '') !== (conversation.activeProjectId ?? '') ||
        !(await this.isProjectCompleted(projectId))
      )
        return null;
      return {
        conversationId: conversation.id,
        to: 'COMPLETED',
        reason: options.reason,
      };
    }

    if (
      conversation.state !== 'AWAITING_APPOINTMENT' ||
      (await this.hasOtherUpcoming(appointment, options.upcomingAfter))
    )
      return null;
    if (kindOf(appointment) === 'consultation')
      return {
        conversationId: conversation.id,
        to: 'WANTS_TO_BOOK',
        reason: options.reason,
      };
    if (await this.isProjectCompleted(projectId))
      return {
        conversationId: conversation.id,
        to: 'COMPLETED',
        reason: options.reason,
      };
    return {
      conversationId: conversation.id,
      to: 'PROJECT_IN_PROGRESS',
      reason: options.reason,
      projectId: projectId ?? undefined,
    };
  }

  async apply(advance: ConversationAdvance, actor: StateActor): Promise<void> {
    await this.machine.transition(advance.conversationId, advance.to, {
      actor,
      reason: advance.reason,
      extra:
        advance.to === 'WANTS_TO_BOOK'
          ? // A consultation hands the conversation back to the bot to book the tattoo.
            {
              status: 'bot_active',
              isStaffCalled: false,
              staffCallReason: null,
              staffCallDetails: null,
            }
          : advance.to === 'PROJECT_IN_PROGRESS'
            ? { activeProjectId: advance.projectId ?? null }
            : undefined,
    });
  }

  /**
   * A manual status change in the calendar moves the conversation only if it is waiting for this
   * appointment: a customer booking another piece keeps that conversation. Never throws; the
   * reconciler is the safety net.
   */
  async afterManualStatus(
    appointment: AppointmentRef,
    status: 'no_show' | 'completed',
    now: Date = new Date(),
  ): Promise<void> {
    try {
      if (status === 'no_show') {
        const conversation = await this.findWaitingOn(appointment, now);
        if (!conversation) return;
        await this.machine.transition(conversation.id, 'COMPLETED', {
          actor: 'staff',
          reason: 'appointment_no_show',
          extra: {
            status: 'closed',
            isStaffCalled: false,
            staffCallReason: 'no_show',
          },
        });
        return;
      }
      // A finished session waits for its close-out; a finished consultation hands the conversation
      // back to the bot to book the tattoo.
      if (kindOf(appointment) !== 'consultation') return;
      const advance = await this.plan(appointment, {
        upcomingAfter: now,
        reason: 'sketch_completed_loop_to_tattoo',
      });
      if (advance) await this.apply(advance, 'staff');
    } catch (error) {
      this.logger.error(
        `moving the conversation after ${status} of ${appointment.id} failed: ${String(error)}`,
      );
    }
  }

  /** After a session is closed: the conversation moves on, or stays if it is about something else. Never throws. */
  async afterClosedSession(
    appointment: AppointmentRef,
    now: Date = new Date(),
  ): Promise<void> {
    try {
      const advance = await this.plan(appointment, {
        upcomingAfter: now,
        reason: 'session_closed',
      });
      if (advance) await this.apply(advance, 'staff');
    } catch (error) {
      this.logger.error(
        `conversation advance after closing ${appointment.id} failed: ${String(error)}`,
      );
    }
  }
}
