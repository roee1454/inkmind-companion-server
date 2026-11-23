import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const studioSettingsSchema = z.object({
  studioName: z.string(),
  timezone: z.string(),
  currency: z.string(),
  /** A time-limited link; fetch the settings again when it expires. */
  logoUrl: z.string().nullable(),
  onboardingCompleted: z.boolean(),
});

export const updateStudioSettingsSchema = z.object({
  studioName: z
    .string()
    .trim()
    .min(2, 'נא להזין שם סטודיו תקין (לפחות 2 תווים)'),
});

export class StudioSettingsDto extends createZodDto(studioSettingsSchema) {}
export class UpdateStudioSettingsDto extends createZodDto(
  updateStudioSettingsSchema,
) {}
