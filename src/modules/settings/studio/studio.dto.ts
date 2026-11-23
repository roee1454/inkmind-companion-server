import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const studioSettingsSchema = z.object({
  studioName: z.string(),
  timezone: z.string(),
  currency: z.string(),
  /** A time-limited link; fetch the settings again when it expires. */
  logoUrl: z.string().nullable(),
  onboardingCompleted: z.boolean(),
  /** The address line of booking messages. */
  locationText: z.string(),
  /** Who the bot sends piercing enquiries to, e.g. "דולב בטלפון 055-3063884". */
  piercingReferral: z.string(),
});

export const updateStudioSettingsSchema = z.object({
  studioName: z
    .string()
    .trim()
    .min(2, 'נא להזין שם סטודיו תקין (לפחות 2 תווים)')
    .optional(),
  locationText: z.string().trim().min(1).max(300).optional(),
  piercingReferral: z.string().trim().min(1).max(200).optional(),
});

export class StudioSettingsDto extends createZodDto(studioSettingsSchema) {}
export class UpdateStudioSettingsDto extends createZodDto(
  updateStudioSettingsSchema,
) {}
