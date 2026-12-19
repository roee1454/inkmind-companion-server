import { z } from 'zod';
import type { CustomerSource } from '../intake/source.rules.js';

/** What a submitted health declaration says about the customer, as the form gave it. */
export interface HealthDeclarationFiling {
  name: string;
  /** As typed in the form: any format. */
  phone: string;
  email: string | null;
  notes: string;
  allergies: string | null;
  formUrl: string | null;
  submittedAt: Date;
  answers: unknown;
  /** The marketing source the survey answers name, when they do. */
  source: CustomerSource | null;
  /**
   * The answers raise a medical alert: the declaration is kept, but the customer is not signed until staff approve
   * it, so a moved or new appointment cannot skip the review (B-03).
   */
  flagged?: boolean;
  /** The customer of the form's link (B-75): filed on them, whoever filled it in and from whatever phone. */
  customerId?: string;
}

export const DEFAULT_HEALTH_DECLARATION_VALIDITY_MONTHS = 6;
export const HEALTH_DECLARATION_VALIDITY_DAYS = 180;

/**
 * Checks whether a customer's health declaration is still valid based on studio policy.
 * @param dateStr Submission timestamp
 * @param validityMonthsOrNow Number of months valid (-1: never, 0: per-appointment, >0: months), or Date for legacy calls
 * @param maybeNow Evaluation timestamp
 */
export function isHealthDeclarationValid(
  dateStr?: string | null,
  validityMonthsOrNow:
    number | Date = DEFAULT_HEALTH_DECLARATION_VALIDITY_MONTHS,
  maybeNow: Date = new Date(),
): boolean {
  if (!dateStr) return false;
  const validityMonths =
    typeof validityMonthsOrNow === 'number'
      ? validityMonthsOrNow
      : DEFAULT_HEALTH_DECLARATION_VALIDITY_MONTHS;
  const now =
    validityMonthsOrNow instanceof Date ? validityMonthsOrNow : maybeNow;

  if (validityMonths === -1) return true; // Never expires
  if (validityMonths === 0) return false; // Per-appointment (always requires renewal for new appointment)

  const submittedTime = new Date(dateStr).getTime();
  if (Number.isNaN(submittedTime)) return false;
  const ageMs = now.getTime() - submittedTime;
  if (ageMs < 0) return true;
  const maxAgeMs = validityMonths * 30 * 24 * 60 * 60 * 1000;
  return ageMs <= maxAgeMs;
}

/** `HealthForm.answers`: question key to answer, as the form submits them. */
export const healthFormAnswersSchema = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]));
export type HealthFormAnswers = z.infer<typeof healthFormAnswersSchema>;

/**
 * What a filed declaration writes onto the customer card. The name typed in the form is the customer's full
 * Hebrew name, so it replaces the WhatsApp profile name (which only stands in until the form arrives). The
 * email is added only when the card has none; staff edits are kept.
 */
export function customerFieldsFromForm(
  existing: { name: string | null; email: string | null },
  filing: Pick<HealthDeclarationFiling, 'name' | 'email'>,
): { name?: string; email?: string } {
  const formName = filing.name.trim().replace(/\s+/g, ' ');
  return {
    ...(formName && formName !== existing.name ? { name: formName } : {}),
    ...(!existing.email?.trim() && filing.email ? { email: filing.email } : {}),
  };
}
