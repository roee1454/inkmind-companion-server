import { z } from 'zod';

/**
 * What a brand-new `Settings` row starts with. Every other column has its default in
 * `prisma/schema/studio.prisma`, so reading settings never needs a per-field fallback.
 * `studioName` stays empty: an empty name is how onboarding knows the studio is not named yet.
 */
export const SETTINGS_DEFAULTS = {
  studioName: '',
  timezone: 'Asia/Jerusalem',
  currency: 'ILS',
} as const;

/** The fixed customer texts of the new bot (`Settings.botTexts`); placeholders are `{name}`. */
export const botTextsSchema = z.object({
  slotConfirmation: z.string().min(1),
  depositNotice: z.string().min(1),
  healthFormRequest: z.string().min(1),
  paymentDetails: z.string().min(1),
  bookingConfirmed: z.string().min(1),
  holdReminder: z.string().min(1),
  holdExpired: z.string().min(1),
  appointmentReminder: z.string().min(1),
  /** The studio cancelled the appointment (A20): an apology, before the nearest free slots. */
  studioCancelled: z.string().min(1),
});
export type BotTexts = z.infer<typeof botTextsSchema>;
