import { workWindowSchema } from './staff.dto.js';
import { z } from 'zod';

/** Pure helpers for staff data. No Nest or Prisma imports. */

/** Adds `https://` to a bare domain or handle link; empty input becomes null. */
export function normalizeUrl(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return null;
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

const workHoursSchema = z.array(workWindowSchema);

/** Working hours as stored (Json). Anything that does not parse reads as "no hours" rather than failing a list. */
export function parseWorkHours(
  value: unknown,
): z.infer<typeof workHoursSchema> {
  const parsed = workHoursSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}
