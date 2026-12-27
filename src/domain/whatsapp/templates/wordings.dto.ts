import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { WORDING_LANGUAGES, WORDING_MAX_LENGTH } from './wording.rules.js';

const languageSchema = z.enum(WORDING_LANGUAGES);

export const templateWordingSchema = z.object({
  id: z.string(),
  templateKey: z.string(),
  language: languageSchema,
  /** The text as staff wrote it, with `{name}` variables. */
  body: z.string(),
  /**
   * `waiting`: at Meta's review. `approved`: can be sent. `marketing`: approved, but not as a service message, so it
   * is never sent. `rejected`: refused. `stopped`: paused, disabled or deleted on Meta.
   */
  state: z.enum(['waiting', 'approved', 'marketing', 'rejected', 'stopped']),
  /** It is what customers get for this template and language. */
  inUse: z.boolean(),
  /** Why Meta refused it, in words staff can act on; null unless `state` is `rejected`. */
  reason: z.string().nullable(),
  submittedAt: z.iso.datetime(),
  /** When Meta answered; null while it waits. */
  decidedAt: z.iso.datetime().nullable(),
  submittedByName: z.string().nullable(),
});

export const templateWordingsSchema = z.object({
  /** False while the WhatsApp account cannot send a wording to Meta (the business account is not set up). */
  canSubmit: z.boolean(),
  templates: z.array(
    z.object({
      /** The template's name in the catalog and on Meta (`hold_reminder`). */
      key: z.string(),
      label: z.string(),
      /** When it is sent, in one line. */
      description: z.string(),
      /** The step of the customer's journey (1 to 7); null for a template only staff send. */
      step: z.number().int().nullable(),
      /** What a wording may use, as `{key}`. */
      variables: z.array(
        z.object({
          key: z.string(),
          label: z.string(),
          example: z.object({ he: z.string(), en: z.string() }),
        }),
      ),
      languages: z.array(
        z.object({
          language: languageSchema,
          /** The original on Meta, in the form staff write (`{name}`); null when the account has none in this language. */
          original: z.object({ body: z.string(), approved: z.boolean() }).nullable(),
          /** What customers get now: the original, the wording marked `inUse`, or nothing while neither is approved. */
          sent: z.enum(['original', 'wording', 'none']),
          /** Newest first. */
          wordings: z.array(templateWordingSchema),
        }),
      ),
    }),
  ),
});

export const submitWordingSchema = z.object({
  templateKey: z.string().min(1),
  language: languageSchema.default('he'),
  body: z.string().min(1).max(WORDING_MAX_LENGTH * 2),
});

export const useWordingSchema = z.object({
  templateKey: z.string().min(1),
  language: languageSchema.default('he'),
  /** The approved wording to send from now on; null goes back to the original. */
  wordingId: z.string().min(1).nullable(),
});

export class TemplateWordingDto extends createZodDto(templateWordingSchema) {}
export class TemplateWordingsDto extends createZodDto(templateWordingsSchema) {}
export class SubmitWordingDto extends createZodDto(submitWordingSchema) {}
export class UseWordingDto extends createZodDto(useWordingSchema) {}
