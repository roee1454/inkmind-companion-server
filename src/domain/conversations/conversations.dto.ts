import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  BotTurnPhase,
  ConversationStatus,
  MediaCategory,
  MessageDirection,
  MessageStatus,
  MessageType,
  SenderType,
} from '../../generated/prisma/enums.js';

export const conversationSchema = z.object({
  id: z.string(),
  customerId: z.string(),
  customerName: z.string(),
  customerPhone: z.string(),
  customerSource: z.string().nullable(),
  /** BC-102: the customer is on the studio's blacklist; their card (`/customers/{id}`) says why. They are still answered. */
  customerBlacklisted: z.boolean(),
  status: z.enum(ConversationStatus),
  staffCallReason: z.string().nullable(),
  /** Why the bot called staff, for the reason sheet; null when it gave no explanation. */
  staffCallDetails: z.string().nullable(),
  lastMessageAt: z.iso.datetime().nullable(),
  /** The inbox line: the last message sent to or from the customer. */
  lastMessagePreview: z.string(),
  lastMessageSender: z.enum(SenderType).nullable(),
  /** When WhatsApp's 24-hour free-reply window closes. */
  windowExpiresAt: z.iso.datetime().nullable(),
  unreadCount: z.number().int(),
  /** null = idle, `cooldown` = the 10 s inbound debounce is open, `typing` = the bot's turn is running. */
  botTurnPhase: z.enum(BotTurnPhase).nullable(),
  /** New engine: who answers the customer now. */
  control: z.enum(['bot', 'staff', 'paused', 'blocked']),
  /** B-60: while `control` is `paused`, when the bot answers again. */
  pausedUntil: z.iso.datetime().nullable(),
  /** New engine: this conversation's bot level; null follows the studio (`/settings/customer-bot`). */
  botLevelOverride: z.enum(['off', 'supervised', 'free']).nullable(),
  /** The language the bot writes to this customer in (B-58). */
  language: z.enum(['he', 'en']),
  /** B-88: a reply the bot wrote waits for staff to send, edit or discard (`/conversations/{id}/bot-draft`). */
  draftWaiting: z.boolean(),
  /** BC-087: questions the bot passed to staff that still wait for an answer (`/parked-questions`). */
  openParkedQuestions: z.number().int(),
  /** BC-197: when staff archived it, for the whole studio; null in the inbox. A message of the customer or of staff brings it back. */
  archivedAt: z.iso.datetime().nullable(),
  /** BC-197: staff marked it unread, for the whole studio, though every message in it was seen (`unreadCount` stays 0). */
  markedUnread: z.boolean(),
  /** BC-197: the staff who keep it at the top of their inbox, and the ones who get no push for its messages (their ids). */
  pinnedBy: z.array(z.string()),
  mutedBy: z.array(z.string()),
  /** BC-202: the chat with this customer from before the studio worked here (`/past-chats/{id}/messages`), shown above the messages; null for none. */
  pastChatId: z.string().nullable(),
});

export const messageSchema = z.object({
  id: z.string(),
  direction: z.enum(MessageDirection),
  senderType: z.enum(SenderType),
  /** The staff member who sent it; null for the customer and the bot. */
  senderStaffId: z.string().nullable(),
  senderStaffName: z.string().nullable(),
  type: z.enum(MessageType),
  body: z.string(),
  /** A time-limited link to the attached file; null when there is none. For a voice note, a copy every phone can play. */
  mediaUrl: z.string().nullable(),
  /** The same file as a download under its own name (the browser saves it instead of showing it); null without a file. */
  mediaDownloadUrl: z.string().nullable(),
  /** BC-069: the file's content type, name, size in bytes and, for a picture, its width and height as shown. Null when unknown. */
  mediaMime: z.string().nullable(),
  mediaName: z.string().nullable(),
  mediaBytes: z.number().int().nullable(),
  mediaWidth: z.number().int().nullable(),
  mediaHeight: z.number().int().nullable(),
  /** A voice note's length and waveform for the player (BC-070); null for every other message and until they are made. */
  audio: z
    .object({
      durationMs: z.number().int(),
      /** Bar heights from 0 to 100, oldest sound first. */
      waveform: z.array(z.number().int()),
    })
    .nullable(),
  status: z.enum(MessageStatus).nullable(),
  timestamp: z.iso.datetime(),
  replyToWamid: z.string().nullable(),
  /** BC-198: the message this one answers, as its quote shows it; null when it quotes nothing, or a message we never stored. */
  quoted: z
    .object({
      id: z.string(),
      senderType: z.enum(SenderType),
      senderStaffName: z.string().nullable(),
      type: z.enum(MessageType),
      body: z.string(),
    })
    .nullable(),
  /** BC-198: the emoji the customer and the studio reacted to it with; null for none. */
  customerReaction: z.string().nullable(),
  studioReaction: z.string().nullable(),
  errorDetail: z.string().nullable(),
  seen: z.boolean(),
  mediaCategory: z.enum(MediaCategory).nullable(),
  whatsappMessageId: z.string(),
  appointmentId: z.string().nullable(),
  /** The id the app gave its send (BC-068), so it can swap its own copy for this one; null for everything else. */
  clientId: z.string().nullable(),
  /** BC-087: the parked question this staff message answered; null for every other message. */
  answersParkedQuestion: z.string().nullable(),
});

export const messagesPageSchema = z.object({
  /** Oldest first. */
  messages: z.array(messageSchema),
  /** True when older messages exist: pass the id of the first message as `before`. */
  hasMore: z.boolean(),
});

export const messagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(1000).default(50),
  /** A message id: only messages older than it. */
  before: z.string().optional(),
});

export const seenResultSchema = z.object({
  readNotifications: z.number().int(),
});
export const unseenCountSchema = z.object({ count: z.number().int() });

export class ConversationDto extends createZodDto(conversationSchema) {}
export class MessageDto extends createZodDto(messageSchema) {}
export class MessagesPageDto extends createZodDto(messagesPageSchema) {}
export class MessagesQueryDto extends createZodDto(messagesQuerySchema) {}
export class SeenResultDto extends createZodDto(seenResultSchema) {}
export class UnseenCountDto extends createZodDto(unseenCountSchema) {}
