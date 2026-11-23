import type {
  DepositApplication,
  DepositPerSession,
  PostProjectFeedback,
  TouchUpPolicy,
} from '../../../generated/prisma/enums.js';

export type { DepositApplication, DepositPerSession };

/**
 * How the studio runs a project: touch-ups, deposits across sessions, healing time, follow-ups,
 * when a quiet lead counts as lost. Several of these are the studio's call and may still be open,
 * so the stored settings keep "not decided yet" as null and every consumer reads the resolved
 * policy, whose defaults are how the system behaved before these settings existed.
 * Pure: no Nest or Prisma imports.
 */

/** What the studio decided. null = not decided yet. */
export interface ProjectPolicySettings {
  touchUpPolicy: TouchUpPolicy | null;
  touchUpFreeDays: number | null;
  depositApplication: DepositApplication | null;
  depositPerSession: DepositPerSession | null;
  healingPeriodDays: number | null;
  consultationFollowupDays: number | null;
  consultationLostAfterDays: number | null;
  inquiryLostAfterDays: number | null;
  dormantAfterMonths: number | null;
  postProjectFeedback: PostProjectFeedback | null;
  easyReviewLink: string | null;
}

export type TouchUpRule =
  | { kind: 'undecided' }
  | { kind: 'free_within_days'; days: number }
  | { kind: 'charged' };

/** The policy every consumer applies. */
export interface ProjectPolicy {
  /** Undecided: every touch-up request goes to staff. */
  touchUp: TouchUpRule;
  /** Which session a deposit is suggested against when closing a multi-session project. */
  depositApplication: DepositApplication;
  /** Undecided behaves as `required`: every booking goes through pricing and a deposit. */
  depositPerSession: DepositPerSession;
  healingPeriodDays: number;
  consultationFollowupDays: number;
  consultationLostAfterDays: number;
  inquiryLostAfterDays: number;
  dormantAfterMonths: number;
  postProjectFeedback: PostProjectFeedback;
  easyReviewLink: string | null;
}

export const MAX_POLICY_DAYS = 365;
export const MAX_POLICY_MONTHS = 120;

export const DEFAULT_PROJECT_POLICY: ProjectPolicy = {
  touchUp: { kind: 'undecided' },
  depositApplication: 'first_session',
  depositPerSession: 'required',
  healingPeriodDays: 21,
  consultationFollowupDays: 3,
  consultationLostAfterDays: 30,
  inquiryLostAfterDays: 7,
  dormantAfterMonths: 12,
  postProjectFeedback: 'review_links',
  easyReviewLink: null,
};

function touchUpRule(settings: ProjectPolicySettings): TouchUpRule {
  if (settings.touchUpPolicy === 'charged') return { kind: 'charged' };
  // A free window without a length can't be applied, so it stays with staff.
  if (
    settings.touchUpPolicy === 'free_within_days' &&
    settings.touchUpFreeDays !== null
  ) {
    return { kind: 'free_within_days', days: settings.touchUpFreeDays };
  }
  return { kind: 'undecided' };
}

export function resolveProjectPolicy(
  settings: ProjectPolicySettings,
): ProjectPolicy {
  const d = DEFAULT_PROJECT_POLICY;
  return {
    touchUp: touchUpRule(settings),
    depositApplication: settings.depositApplication ?? d.depositApplication,
    depositPerSession: settings.depositPerSession ?? d.depositPerSession,
    healingPeriodDays: settings.healingPeriodDays ?? d.healingPeriodDays,
    consultationFollowupDays:
      settings.consultationFollowupDays ?? d.consultationFollowupDays,
    consultationLostAfterDays:
      settings.consultationLostAfterDays ?? d.consultationLostAfterDays,
    inquiryLostAfterDays:
      settings.inquiryLostAfterDays ?? d.inquiryLostAfterDays,
    dormantAfterMonths: settings.dormantAfterMonths ?? d.dormantAfterMonths,
    postProjectFeedback: settings.postProjectFeedback ?? d.postProjectFeedback,
    easyReviewLink: settings.easyReviewLink,
  };
}

/** A free touch-up window needs its length. Returns the message for the first problem, or null. */
export function validateProjectPolicy(
  settings: ProjectPolicySettings,
): string | null {
  if (
    settings.touchUpPolicy === 'free_within_days' &&
    settings.touchUpFreeDays === null
  ) {
    return 'יש להזין עד כמה ימים הטאץ׳-אפ חינם.';
  }
  return null;
}
