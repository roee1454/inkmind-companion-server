import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ParkedQuestionState, ParkedQuestionTopic } from '../../../generated/prisma/enums.js';

/** BC-087: a customer question the bot could not answer; staff answer it while the bot carries on with the booking. */
export const parkedQuestionSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  customerId: z.string(),
  customerName: z.string().nullable(),
  topic: z.enum(ParkedQuestionTopic),
  /** The question in a few words, as the bot passed it on. */
  question: z.string(),
  /** The customer's own words, up to 300 characters. */
  customerWords: z.string().nullable(),
  /** The customer's message that asked it, for the line under that bubble. */
  messageId: z.string().nullable(),
  /** `open`, `reminded` and `escalated` wait for staff; the rest are over. */
  state: z.enum(ParkedQuestionState),
  /** How many times the customer asked it while it waited. */
  askCount: z.number().int(),
  createdAt: z.iso.datetime(),
  lastAskedAt: z.iso.datetime(),
  /** The request the conversation was about when it was asked, as it is now: context for the answer. */
  request: z
    .object({
      id: z.string(),
      state: z.string(),
      kind: z.enum(['consultation', 'session', 'touch_up']).nullable(),
      artistName: z.string().nullable(),
    })
    .nullable(),
  /** When WhatsApp's 24-hour free-reply window of the conversation closes; after it only a template reaches the customer. */
  windowExpiresAt: z.iso.datetime().nullable(),
  /** The conversation's language: staff answer a customer who writes English in English. */
  language: z.enum(['he', 'en']),
  /** The answer staff sent through `/answer`, or null. */
  answer: z.object({ text: z.string(), at: z.iso.datetime(), byName: z.string().nullable() }).nullable(),
});
export type ParkedQuestionDto = z.infer<typeof parkedQuestionSchema>;

export const parkedQuestionsSchema = z.object({ questions: z.array(parkedQuestionSchema) });
export class ParkedQuestionsDto extends createZodDto(parkedQuestionsSchema) {}

export const parkedQuestionsQuerySchema = z.object({
  /** `open` (default): the ones waiting for staff; `all`: also the answered, resolved and cancelled ones. */
  state: z.enum(['open', 'all']).default('open'),
  conversationId: z.string().optional(),
});
export class ParkedQuestionsQueryDto extends createZodDto(parkedQuestionsQuerySchema) {}

export const answerParkedQuestionSchema = z.object({
  /** Sent to the customer as staff wrote it; the conversation stays with whoever has it. */
  text: z.string().max(4096),
  /** As in a staff send (BC-068): the same id again answers with the message already sent. */
  clientId: z.uuid().optional(),
  /** Staff chose to keep the answer as a frequently asked question, so the bot answers it alone next time. */
  saveAsFaq: z.object({ question: z.string().trim().min(1).max(500) }).optional(),
});
export class AnswerParkedQuestionDto extends createZodDto(answerParkedQuestionSchema) {}

export const resolveParkedQuestionSchema = z.object({
  /** `answered_in_chat`: staff answered another way (in the chat, by phone, with a template); `not_needed`: no answer is owed. */
  how: z.enum(['answered_in_chat', 'not_needed']),
  /** The staff message in the conversation that answered it, when there is one. */
  messageId: z.string().optional(),
});
export class ResolveParkedQuestionDto extends createZodDto(resolveParkedQuestionSchema) {}
