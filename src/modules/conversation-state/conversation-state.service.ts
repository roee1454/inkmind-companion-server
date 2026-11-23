import { Injectable, Logger } from '@nestjs/common';
import { domainError } from '../../common/errors/domain-error.js';
import type { Conversation, Prisma } from '../../generated/prisma/client.js';
import type { Tx } from '../../infra/prisma/tx.js';
import type {
  ConversationState,
  ConversationStatus,
} from '../../generated/prisma/enums.js';
import { isUniqueViolation } from '../../infra/prisma/prisma-errors.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { conversationLink } from '../notifications/notifications.rules.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import {
  canTransition,
  toConversationState,
  TRANSITIONS,
  type StateActor,
} from './conversation-state.rules.js';

export interface TransitionOptions {
  actor: StateActor;
  /** Short machine-ish cause, e.g. the tool or action that triggered it. */
  reason: string;
  /** Extra conversation fields written atomically with the state (tattoo info, status resets, ...). */
  extra?: Omit<Prisma.ConversationUncheckedUpdateInput, 'state'>;
}

export interface ConversationStart {
  state: ConversationState;
  status?: ConversationStatus;
  actor: StateActor;
  reason: string;
}

/**
 * The single writer of `Conversation.state` (FLOW-5). Every state change validates against
 * `TRANSITIONS`, writes the conversation and logs `state_transitions` in one transaction, and an illegal
 * move is logged as REJECTED, tells staff, and throws so a bot tool or a staff action surfaces the
 * failure instead of silently corrupting the funnel. Replaces `state-machine.ts`, the PocketBase hook
 * `conversation-state` and `audit_log` (rejected moves and staff overrides are rows of `state_transitions`).
 */
@Injectable()
export class ConversationStateService {
  private readonly logger = new Logger(ConversationStateService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * Moves a conversation to `to`. A move to the state it is already in is an idempotent no-op that
   * still writes `extra` (a staff double-click or a re-sent quote must not explode). Pass `tx` to make
   * the move part of the caller's transaction.
   */
  async transition(
    conversationId: string,
    to: ConversationState,
    options: TransitionOptions,
    tx?: Tx,
  ): Promise<{ from: ConversationState; conversation: Conversation }> {
    if (!tx) {
      return this.prisma.$transaction((inner) =>
        this.apply(inner, conversationId, to, options),
      );
    }
    return this.apply(tx, conversationId, to, options);
  }

  /**
   * The customer's conversation, created in `start.state` when they have none. Every conversation begins
   * with a transition row, so `stateEnteredAt` is never null. Two callers racing on a new customer end up
   * with the same row.
   */
  async startConversation(
    customerId: string,
    start: ConversationStart,
  ): Promise<Conversation> {
    const existing = await this.prisma.conversation.findUnique({
      where: { customerId },
    });
    if (existing) return existing;
    try {
      return await this.prisma.$transaction(async (tx) => {
        const created = await tx.conversation.create({
          data: {
            customerId,
            state: start.state,
            ...(start.status ? { status: start.status } : {}),
          },
        });
        await tx.stateTransition.create({
          data: {
            entity: 'conversations',
            entityId: created.id,
            from: null,
            to: start.state,
            actor: start.actor,
            reason: start.reason.slice(0, 200),
          },
        });
        return created;
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return this.prisma.conversation.findUniqueOrThrow({
        where: { customerId },
      });
    }
  }

  /** When the conversation entered its current state; null when the log has no entry for it. */
  async stateEnteredAt(conversationId: string): Promise<Date | null> {
    const row = await this.prisma.stateTransition.findFirst({
      where: {
        entity: 'conversations',
        entityId: conversationId,
        outcome: 'APPLIED',
      },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    return row?.createdAt ?? null;
  }

  private async apply(
    tx: Tx,
    conversationId: string,
    to: ConversationState,
    options: TransitionOptions,
  ): Promise<{ from: ConversationState; conversation: Conversation }> {
    // Serialises writers of the same conversation (two webhooks, a staff click and a bot tool).
    await tx.$queryRaw`SELECT id FROM conversations WHERE id = ${conversationId} FOR UPDATE`;
    const conversation = await tx.conversation.findUnique({
      where: { id: conversationId },
      select: { state: true },
    });
    if (!conversation)
      throw domainError(404, 'conversation_not_found', 'השיחה לא נמצאה.');
    const from = toConversationState(conversation.state);

    const legal = from === to || TRANSITIONS[from].includes(to);
    if (!legal && !canTransition(from, to, options.actor)) {
      await this.reject(conversationId, from, to, options);
      throw domainError(
        409,
        'invalid_state_transition',
        `מעבר מצב שיחה לא חוקי: ${from} → ${to}`,
      );
    }

    const updated = await tx.conversation.update({
      where: { id: conversationId },
      data: {
        ...options.extra,
        state: to,
        // A finished funnel ends the project the bot was booking for; the next inquiry starts a new one.
        ...(to === 'COMPLETED' ? { activeProjectId: null } : {}),
      },
    });

    if (from !== to) {
      const override = !legal;
      if (override) {
        this.logger.warn(
          `Staff override ${from} → ${to} (${options.reason}) conversation=${conversationId}`,
        );
      }
      await tx.stateTransition.create({
        data: {
          entity: 'conversations',
          entityId: conversationId,
          from,
          to,
          actor: options.actor,
          reason: options.reason.slice(0, 200),
          ...(override ? { meta: { override: true } } : {}),
        },
      });
      this.logger.log(
        `${from} → ${to} (${options.actor}: ${options.reason}) conversation=${conversationId}`,
      );
    }
    return { from, conversation: updated };
  }

  /** Written outside the failing transaction, which rolls back. Never breaks the caller. */
  private async reject(
    conversationId: string,
    from: ConversationState,
    to: ConversationState,
    options: TransitionOptions,
  ): Promise<void> {
    this.logger.error(
      `REJECTED ${from} → ${to} (${options.actor}: ${options.reason}) conversation=${conversationId}`,
    );
    await this.prisma.stateTransition
      .create({
        data: {
          entity: 'conversations',
          entityId: conversationId,
          from,
          to,
          outcome: 'REJECTED',
          actor: options.actor,
          reason: options.reason.slice(0, 200),
        },
      })
      .catch(() => null);
    await this.notifications
      .create({
        title: 'נחסם מעבר מצב שיחה לא חוקי',
        message: `ניסיון מעבר ${from} → ${to} (גורם: ${options.actor}, סיבה: ${options.reason}). המצב לא שונה — ייתכן שנדרשת בדיקה ידנית של השיחה.`,
        type: 'error',
        link: conversationLink(conversationId),
      })
      .catch(() => null);
  }
}
