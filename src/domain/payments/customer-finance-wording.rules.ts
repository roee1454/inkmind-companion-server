import type { DepositPerSession } from '../settings/project-policy/project-policy.rules.js';

/**
 * How the studio's quote words deposits across sessions. Which session a deposit is set against is the
 * studio's setting (docs/projects-payments/decisions.md: every session takes its own deposit).
 */
export function perSessionDepositNote(
  depositPerSession: DepositPerSession,
): string {
  return depositPerSession === 'required'
    ? 'לכל מפגש נגבית מקדמה משלו, שמקוזזת מהתשלום על אותו מפגש.'
    : 'המקדמה נגבית פעם אחת, לשריון המפגש הראשון.';
}
