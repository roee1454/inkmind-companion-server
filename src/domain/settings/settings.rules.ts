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
