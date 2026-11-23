import { updatePolicySettingsSchema } from './policy.dto.js';

// Ported from the old app's tests/features/settings/ai/ai-tab.test.ts (saveStudioPolicySchema)
// and onboarding/onboarding-validations.test.ts (saveOnboardingPaymentsSchema).
describe('updatePolicySettingsSchema (was saveStudioPolicySchema)', () => {
  it('accepts a complete policy', () => {
    const result = updatePolicySettingsSchema.safeParse({
      paymentInstructions: 'ביט למספר 052-1234567',
      reviewLink: 'https://g.page/r/inkmind/review',
      cancellationCutoffHours: 48,
      healthDeclarationFormUrl: 'https://forms.google.com/test',
      healthDeclarationValidityMonths: 6,
    });
    expect(result.success && result.data).toMatchObject({
      cancellationCutoffHours: 48,
      healthDeclarationValidityMonths: 6,
    });
  });

  it('permits 0 cutoff hours: free cancellation at any time (old Bug 20)', () => {
    const result = updatePolicySettingsSchema.safeParse({
      cancellationCutoffHours: 0,
    });
    expect(result.success && result.data.cancellationCutoffHours).toBe(0);
  });

  it('rejects negative cutoff hours', () => {
    expect(
      updatePolicySettingsSchema.safeParse({ cancellationCutoffHours: -5 })
        .success,
    ).toBe(false);
  });

  it.each([
    [-1, 'never expires'],
    [0, 'renew for every appointment'],
    [6, 'six months'],
    [120, 'ten years'],
  ])('permits %i months of health declaration validity (%s)', (months) => {
    const result = updatePolicySettingsSchema.safeParse({
      healthDeclarationValidityMonths: months,
    });
    expect(result.success && result.data.healthDeclarationValidityMonths).toBe(
      months,
    );
  });

  it.each([-2, 121, 2.5])('rejects %s months', (months) => {
    expect(
      updatePolicySettingsSchema.safeParse({
        healthDeclarationValidityMonths: months,
      }).success,
    ).toBe(false);
  });

  it('accepts an empty body: a PATCH may change nothing', () => {
    expect(updatePolicySettingsSchema.safeParse({}).success).toBe(true);
  });
});

describe('deposit fields (was saveOnboardingPaymentsSchema)', () => {
  it('accepts depositRequired=false with any amount, including 0 or null', () => {
    expect(
      updatePolicySettingsSchema.safeParse({
        depositRequired: false,
        depositAmount: 0,
        paymentInstructions: '',
      }).success,
    ).toBe(true);
    expect(
      updatePolicySettingsSchema.safeParse({
        depositRequired: false,
        depositAmount: null,
      }).success,
    ).toBe(true);
  });

  it('accepts depositRequired=true with a positive amount', () => {
    expect(
      updatePolicySettingsSchema.safeParse({
        depositRequired: true,
        depositAmount: 200,
        paymentInstructions: 'Bit to 050-1234567',
      }).success,
    ).toBe(true);
  });

  it('rejects a negative amount at the schema; "required needs an amount above 0" is checked by PolicyService (see e2e)', () => {
    expect(
      updatePolicySettingsSchema.safeParse({ depositAmount: -1 }).success,
    ).toBe(false);
  });
});
