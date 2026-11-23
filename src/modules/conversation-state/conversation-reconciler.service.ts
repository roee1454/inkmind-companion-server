import { ACTIVE_APPOINTMENT_STATUSES } from '../../common/domain/appointment-status.js';
import { Injectable, Logger } from '@nestjs/common';
import type { Conversation } from '../../generated/prisma/client.js';
import type { ConversationState } from '../../generated/prisma/enums.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { conversationStateLabel } from '../conversations/staff-attention.rules.js';
import { conversationLink } from '../notifications/notifications.rules.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { ConversationFactsLoader } from './conversation-facts.loader.js';
import { toConversationState } from './conversation-state.rules.js';
import { ConversationStateService } from './conversation-state.service.js';
import {
  RECONCILED_STATES,
  detectStateDrift,
  type DriftCorrection,
  type DriftFacts,
} from './state-drift.rules.js';

/** One conversation to correct, as the lifecycle tick plans it (see state-drift.rules.ts). */
export interface ReconcileAction extends DriftCorrection {
  conversationId: string;
  customerName: string;
  from: ConversationState;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Keeps a conversation's state in line with the calendar. Right after staff change a customer's
 * appointments (book, confirm, cancel, move, close a session) the conversation follows at once, with
 * no grace period and no notification; the lifecycle tick (P5) plans and applies the rest.
 */
@Injectable()
export class ConversationReconciler {
  private readonly logger = new Logger(ConversationReconciler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly machine: ConversationStateService,
    private readonly facts: ConversationFactsLoader,
    private readonly notifications: NotificationsService,
  ) {}

  private async openAppointments(
    customerId: string,
    now: Date,
  ): Promise<DriftFacts['openAppointments']> {
    const rows = await this.prisma.appointment.findMany({
      where: {
        customerId,
        status: { in: ACTIVE_APPOINTMENT_STATUSES },
        startTime: { gte: new Date(now.getTime() - DAY_MS) },
      },
      select: { status: true, startTime: true },
    });
    return rows.map((r) => ({
      status: r.status as 'pending' | 'confirmed',
      startsAt: r.startTime.toISOString(),
    }));
  }

  private async planFor(
    conversation: Conversation & { customer: { name: string | null } },
    now: Date,
    graceMinutes?: number,
  ): Promise<ReconcileAction | null> {
    const [appointments, inbound] = await Promise.all([
      this.openAppointments(conversation.customerId, now),
      this.facts.load(conversation, false, now),
    ]);
    const from = toConversationState(conversation.state);
    const correction = detectStateDrift({
      state: from,
      hasActiveProject: Boolean(conversation.activeProjectId),
      facts: {
        openAppointments: appointments,
        activeProject: inbound.activeProject,
        stateEnteredAt: inbound.stateEnteredAt,
      },
      now,
      graceMinutes,
    });
    if (!correction) return null;
    return {
      ...correction,
      conversationId: conversation.id,
      customerName: conversation.customer.name || 'לקוח',
      from,
    };
  }

  /** Every conversation whose state contradicts the facts, and what fixes it. */
  async plan(now: Date = new Date()): Promise<ReconcileAction[]> {
    const conversations = await this.prisma.conversation.findMany({
      where: { state: { in: RECONCILED_STATES } },
      include: { customer: { select: { name: true } } },
    });
    const actions: ReconcileAction[] = [];
    for (const conversation of conversations) {
      const action = await this.planFor(conversation, now);
      if (action) actions.push(action);
    }
    return actions;
  }

  /** The customer's conversation follows the calendar now. Never throws: the tick is the safety net. */
  async reconcileCustomer(
    customerId: string,
    now: Date = new Date(),
  ): Promise<void> {
    try {
      const conversation = await this.prisma.conversation.findUnique({
        where: { customerId },
        include: { customer: { select: { name: true } } },
      });
      if (!conversation) return;
      const action = await this.planFor(conversation, now, 0);
      if (action) await this.apply(action, { notify: false });
    } catch (error) {
      this.logger.error(
        `reconciling the conversation of ${customerId} after a calendar change failed: ${String(error)}`,
      );
    }
  }

  async apply(
    action: ReconcileAction,
    options: { notify: boolean } = { notify: true },
  ): Promise<void> {
    if (action.to) {
      await this.machine.transition(action.conversationId, action.to, {
        actor: 'system',
        reason: action.reason,
        extra: action.clearProject ? { activeProjectId: null } : undefined,
      });
    } else if (action.clearProject) {
      await this.prisma.conversation.update({
        where: { id: action.conversationId },
        data: { activeProjectId: null },
      });
    }
    if (!options.notify) return;
    const change = action.to
      ? `${conversationStateLabel(action.from)} ← ${conversationStateLabel(action.to)}`
      : 'הפרויקט שהסתיים נותק מהשיחה';
    await this.notifications
      .create({
        title: 'מצב השיחה תוקן אוטומטית',
        message: `${action.customerName}: ${change}. מצב השיחה לא התאים לתורים ולפרויקט בפועל.`,
        type: 'warning',
        link: conversationLink(action.conversationId),
      })
      .catch(() => null);
  }
}
