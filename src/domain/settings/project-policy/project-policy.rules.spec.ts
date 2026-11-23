import {
  DEFAULT_PROJECT_POLICY,
  resolveProjectPolicy,
  validateProjectPolicy,
  type ProjectPolicySettings,
} from './project-policy.rules.js';

const UNDECIDED: ProjectPolicySettings = {
  touchUpPolicy: null,
  touchUpFreeDays: null,
  depositApplication: null,
  depositPerSession: null,
  healingPeriodDays: null,
  consultationFollowupDays: null,
  consultationLostAfterDays: null,
  inquiryLostAfterDays: null,
  dormantAfterMonths: null,
  postProjectFeedback: null,
  easyReviewLink: null,
};

describe('resolveProjectPolicy', () => {
  it('falls back to how the system behaved before these settings existed', () => {
    expect(resolveProjectPolicy(UNDECIDED)).toEqual(DEFAULT_PROJECT_POLICY);
    expect(DEFAULT_PROJECT_POLICY).toMatchObject({
      touchUp: { kind: 'undecided' },
      depositApplication: 'first_session',
      depositPerSession: 'required',
      healingPeriodDays: 21,
      inquiryLostAfterDays: 7,
      postProjectFeedback: 'review_links',
    });
  });

  it('applies every decided value (ported)', () => {
    expect(
      resolveProjectPolicy({
        touchUpPolicy: 'free_within_days',
        touchUpFreeDays: 45,
        depositApplication: 'last_session',
        depositPerSession: 'not_required',
        healingPeriodDays: 30,
        consultationFollowupDays: 5,
        consultationLostAfterDays: 60,
        inquiryLostAfterDays: 14,
        dormantAfterMonths: 24,
        postProjectFeedback: 'nps_then_review',
        easyReviewLink: 'https://easy.co.il/page/1',
      }),
    ).toEqual({
      touchUp: { kind: 'free_within_days', days: 45 },
      depositApplication: 'last_session',
      depositPerSession: 'not_required',
      healingPeriodDays: 30,
      consultationFollowupDays: 5,
      consultationLostAfterDays: 60,
      inquiryLostAfterDays: 14,
      dormantAfterMonths: 24,
      postProjectFeedback: 'nps_then_review',
      easyReviewLink: 'https://easy.co.il/page/1',
    });
  });

  it('uses what the studio decided', () => {
    const policy = resolveProjectPolicy({
      ...UNDECIDED,
      touchUpPolicy: 'free_within_days',
      touchUpFreeDays: 30,
      depositApplication: 'last_session',
      depositPerSession: 'not_required',
      healingPeriodDays: 28,
      postProjectFeedback: 'nps_then_review',
      easyReviewLink: 'https://easy.co.il/page/1',
    });
    expect(policy).toMatchObject({
      touchUp: { kind: 'free_within_days', days: 30 },
      depositApplication: 'last_session',
      depositPerSession: 'not_required',
      healingPeriodDays: 28,
      consultationFollowupDays: 3,
      postProjectFeedback: 'nps_then_review',
      easyReviewLink: 'https://easy.co.il/page/1',
    });
  });

  it('keeps touch-ups with staff when the policy is undecided or the free window has no length', () => {
    expect(resolveProjectPolicy(UNDECIDED).touchUp).toEqual({
      kind: 'undecided',
    });
    expect(
      resolveProjectPolicy({ ...UNDECIDED, touchUpPolicy: 'free_within_days' })
        .touchUp,
    ).toEqual({ kind: 'undecided' });
    expect(
      resolveProjectPolicy({ ...UNDECIDED, touchUpPolicy: 'charged' }).touchUp,
    ).toEqual({ kind: 'charged' });
  });

  it('ignores a stray touch-up length when touch-ups are charged', () => {
    expect(
      resolveProjectPolicy({
        ...UNDECIDED,
        touchUpPolicy: 'charged',
        touchUpFreeDays: 30,
      }).touchUp,
    ).toEqual({ kind: 'charged' });
  });
});

describe('validateProjectPolicy', () => {
  it('needs the length of a free touch-up window', () => {
    expect(
      validateProjectPolicy({
        ...UNDECIDED,
        touchUpPolicy: 'free_within_days',
      }),
    ).toContain('ימים');
    expect(
      validateProjectPolicy({
        ...UNDECIDED,
        touchUpPolicy: 'free_within_days',
        touchUpFreeDays: 14,
      }),
    ).toBeNull();
    expect(validateProjectPolicy(UNDECIDED)).toBeNull();
  });
});
