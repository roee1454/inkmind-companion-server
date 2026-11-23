import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** A link, or empty/null to clear it. */
const optionalUrl = z
  .union([z.literal(''), z.url('נא להזין קישור תקין')])
  .nullable()
  .transform((v) => v || null);

export const policySettingsSchema = z.object({
  paymentInstructions: z.string().nullable(),
  reviewLink: z.string().nullable(),
  /** Hours before an appointment after which cancelling costs the deposit. 0 = free cancellation any time. */
  cancellationCutoffHours: z.number().int(),
  healthDeclarationFormUrl: z.string().nullable(),
  /** -1 = never expires, 0 = renew for every appointment, above 0 = valid for that many months. */
  healthDeclarationValidityMonths: z.number().int(),
  depositRequired: z.boolean(),
  depositAmount: z.number().int().nullable(),
});

export const updatePolicySettingsSchema = z.object({
  paymentInstructions: z.string().trim().max(2000).nullable().optional(),
  reviewLink: optionalUrl.optional(),
  cancellationCutoffHours: z
    .number()
    .int()
    .min(0)
    .max(24 * 365)
    .optional(),
  healthDeclarationFormUrl: optionalUrl.optional(),
  /** -1 = never expires, 0 = renew for every appointment, 1 to 120 = valid for that many months. */
  healthDeclarationValidityMonths: z.number().int().min(-1).max(120).optional(),
  depositRequired: z.boolean().optional(),
  depositAmount: z.number().int().min(0).nullable().optional(),
});

export class PolicySettingsDto extends createZodDto(policySettingsSchema) {}
export class UpdatePolicySettingsDto extends createZodDto(
  updatePolicySettingsSchema,
) {}
