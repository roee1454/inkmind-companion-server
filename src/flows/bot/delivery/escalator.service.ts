import { Injectable } from '@nestjs/common';
import { APICallError } from 'ai';
import { Prisma } from '../../../generated/prisma/client.js';
import { WhatsAppApiError } from '../../../integrations/whatsapp/whatsapp.client.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { conversationLink } from '../../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';

/**
 * Tells staff whether a bot turn failed because of a model outage, a WhatsApp send failure or a
 * database error, instead of one generic reason to dig through logs for.
 */
export function classifyBotTurnError(error: unknown): {
  reason: string;
  title: string;
} {
  if (error instanceof WhatsAppApiError) {
    return {
      reason: 'system_whatsapp_error',
      title: 'שליחת וואטסאפ נכשלה בתור הבוט',
    };
  }
  if (
    error instanceof Prisma.PrismaClientKnownRequestError ||
    error instanceof Prisma.PrismaClientUnknownRequestError
  ) {
    return {
      reason: 'system_database_error',
      title: 'שגיאת בסיס נתונים בתור הבוט',
    };
  }
  if (APICallError.isInstance(error)) {
    return { reason: 'system_model_error', title: 'קריאת מודל ה-AI נכשלה' };
  }
  return { reason: 'unhandled_query', title: 'הבוט לא הצליח להשיב' };
}

/** Hands a conversation to staff with a reason and tells them why. */
@Injectable()
export class Escalator {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly notifications: NotificationsService,
  ) {}

  /** False when the conversation was already escalated and nothing changed. */
  async escalate(
    conversationId: string,
    reason: string,
    title: string,
    details: string,
  ): Promise<boolean> {
    const conversation = await this.conversations
      .find(conversationId)
      .catch(() => null);
    // Already escalated: skip the notification so staff is not told twice.
    if (conversation?.status === 'escalated') return false;

    await this.conversations
      .escalate(conversationId, reason, undefined, details)
      .catch(() => null);
    await this.notifications
      .create({
        title,
        message: details,
        type: 'error',
        link: conversationLink(conversationId),
      })
      .catch(() => null);
    return true;
  }
}
