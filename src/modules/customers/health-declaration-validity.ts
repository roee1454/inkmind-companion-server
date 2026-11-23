export const DEFAULT_HEALTH_DECLARATION_VALIDITY_MONTHS = 6;

/**
 * Checks whether a customer's health declaration is still valid based on studio policy.
 * @param dateStr Submission timestamp
 * @param validityMonths -1: never expires, 0: every appointment needs a new one, >0: months
 */
export function isHealthDeclarationValid(
  dateStr?: string | null,
  validityMonths: number = DEFAULT_HEALTH_DECLARATION_VALIDITY_MONTHS,
  now: Date = new Date(),
): boolean {
  if (!dateStr) return false;

  if (validityMonths === -1) return true; // Never expires
  if (validityMonths === 0) return false; // Per-appointment (always requires renewal for new appointment)

  const submittedTime = new Date(dateStr).getTime();
  if (Number.isNaN(submittedTime)) return false;
  const ageMs = now.getTime() - submittedTime;
  if (ageMs < 0) return true;
  const maxAgeMs = validityMonths * 30 * 24 * 60 * 60 * 1000;
  return ageMs <= maxAgeMs;
}
