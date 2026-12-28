import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PastMessageKind } from '../../../generated/prisma/enums.js';
import { toCanonicalE164Phone } from '../../../platform/common/phone/phone.js';

/** Postgres text cannot hold a NUL, and a file from a phone's database may carry one. */
const fileText = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => s.replaceAll('\u0000', '').trim() || null);

export const importedMessageSchema = z.object({
  /** The message's id in the file: the same one sent again is not added twice. */
  key: z.string().min(1).max(200),
  /** The studio wrote it, from its phone. */
  fromStudio: z.boolean(),
  kind: z.enum(PastMessageKind),
  /** The text, or the caption of a picture or a file; null when there is none. */
  body: fileText(65_536).nullable(),
  sentAt: z.iso.datetime(),
});

export const importedChatSchema = z.object({
  /** With the country code; a chat with no number cannot be brought in. */
  phone: z
    .string()
    .transform(toCanonicalE164Phone)
    .pipe(z.string().regex(/^\+[1-9]\d{6,14}$/)),
  /** The contact's name in the phone. */
  name: fileText(200).nullable(),
  /** The name the person gave themselves in WhatsApp, when the file has it. */
  profileName: fileText(200).nullish(),
  messages: z.array(importedMessageSchema).min(1).max(2000),
});

/** A long chat, or many of them, goes in several calls (the body is up to 5 MB). */
export const importPastChatsSchema = z.object({
  chats: z.array(importedChatSchema).min(1).max(200),
});

export const importPastChatsResultSchema = z.object({
  /** The chats of this call. */
  chats: z.number().int(),
  /** The messages that were not here before. */
  addedMessages: z.number().int(),
  /** Of the chats, those of people who already have a conversation: they show in it, not in the archive. */
  joined: z.number().int(),
});

export const pastChatSchema = z.object({
  id: z.string(),
  /** Null when the number was not saved in the phone's contacts. */
  name: z.string().nullable(),
  /** The name the person gave themselves in WhatsApp: for a row with no saved name. */
  profileName: z.string().nullable(),
  phone: z.string(),
  /** The conversation it became; null while it is only in the archive. */
  conversationId: z.string().nullable(),
  messageCount: z.number().int(),
  lastMessageAt: z.iso.datetime(),
  lastMessageKind: z.enum(PastMessageKind),
  lastMessagePreview: z.string(),
  lastMessageFromStudio: z.boolean(),
});

export const pastChatsPageSchema = z.object({
  /** Newest message first. */
  items: z.array(pastChatSchema),
  /** How many there are in all, with the same search. */
  total: z.number().int(),
  /** Pass it as `cursor` for the next page; null on the last one. */
  nextCursor: z.string().nullable(),
});

export const pastChatsQuerySchema = z.object({
  /** Part of a name or of the number. */
  q: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  cursor: z.string().optional(),
});

export const pastMessageSchema = z.object({
  id: z.string(),
  fromStudio: z.boolean(),
  kind: z.enum(PastMessageKind),
  body: z.string(),
  sentAt: z.iso.datetime(),
});

export const pastMessagesPageSchema = z.object({
  /** Oldest first. */
  messages: z.array(pastMessageSchema),
  /** True when older messages exist: pass the id of the first message as `before`. */
  hasMore: z.boolean(),
});

export const pastMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** A message id: only messages older than it. */
  before: z.string().optional(),
});

export class ImportPastChatsDto extends createZodDto(importPastChatsSchema) {}
export class ImportPastChatsResultDto extends createZodDto(importPastChatsResultSchema) {}
export class PastChatDto extends createZodDto(pastChatSchema) {}
export class PastChatsPageDto extends createZodDto(pastChatsPageSchema) {}
export class PastChatsQueryDto extends createZodDto(pastChatsQuerySchema) {}
export class PastMessagesPageDto extends createZodDto(pastMessagesPageSchema) {}
export class PastMessagesQueryDto extends createZodDto(pastMessagesQuerySchema) {}
