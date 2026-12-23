import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const studioSettingsSchema = z.object({
  studioName: z.string(),
  timezone: z.string(),
  currency: z.string(),
  /** Where customers come to; null until the studio writes it. */
  address: z.string().nullable(),
  /** A time-limited link; fetch the settings again when it expires. */
  logoUrl: z.string().nullable(),
  onboardingCompleted: z.boolean(),
});

export const updateStudioSettingsSchema = z.object({
  studioName: z
    .string()
    .trim()
    .min(2, 'נא להזין שם סטודיו תקין (לפחות 2 תווים)'),
  /** Null or an empty text clears it. */
  address: z
    .string()
    .trim()
    .max(200, 'הכתובת ארוכה מדי (עד 200 תווים)')
    .nullable()
    .optional(),
});

export class StudioSettingsDto extends createZodDto(studioSettingsSchema) {}
export class UpdateStudioSettingsDto extends createZodDto(
  updateStudioSettingsSchema,
) {}
