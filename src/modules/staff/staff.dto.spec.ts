import { createStaffSchema, updateStaffSchema } from './staff.dto.js';

// Ported from the old app's tests/features/settings/team/team-tab.test.ts and onboarding/team-step.test.ts.
describe('createStaffSchema (was addStaffSchema)', () => {
  it('accepts a name, email and role', () => {
    const result = createStaffSchema.safeParse({
      name: 'דניאל רז',
      email: 'daniel@inkmind.io',
      role: 'staff',
    });
    expect(result.success && result.data).toEqual({
      name: 'דניאל רז',
      email: 'daniel@inkmind.io',
      role: 'staff',
    });
  });

  it('defaults the role to staff', () => {
    const result = createStaffSchema.safeParse({
      name: 'אלון כהן',
      email: 'alon@inkmind.io',
    });
    expect(result.success && result.data.role).toBe('staff');
  });

  it('accepts an admin', () => {
    const result = createStaffSchema.safeParse({
      name: 'דניאל מנהל',
      email: 'daniel.admin@inkmind.io',
      role: 'admin',
    });
    expect(result.success && result.data.role).toBe('admin');
  });

  it('rejects an invalid email with the same message as before', () => {
    const result = createStaffSchema.safeParse({
      name: 'רועי לוי',
      email: 'not-an-email',
      role: 'admin',
    });
    expect(!result.success && result.error.issues[0]?.message).toBe(
      'נא להזין אימייל תקין',
    );
  });

  it('rejects a name under 2 characters with the same message as before', () => {
    const result = createStaffSchema.safeParse({
      name: 'א',
      email: 'short@inkmind.io',
    });
    expect(!result.success && result.error.issues[0]?.message).toBe(
      'השם חייב להכיל לפחות 2 תווים',
    );
  });

  it('rejects an unsupported role', () => {
    expect(
      createStaffSchema.safeParse({
        name: 'שיראל',
        email: 'shirel@inkmind.io',
        role: 'superadmin',
      }).success,
    ).toBe(false);
  });

  it('normalizes the email to lower case, so the same person cannot be added twice by letter case', () => {
    const result = createStaffSchema.safeParse({
      name: 'Noa Artist',
      email: '  Noa@Studio.TEST ',
    });
    expect(result.success && result.data.email).toBe('noa@studio.test');
  });
});

describe('updateStaffSchema', () => {
  it('requires at least one working window when hours are sent, and a real range in each', () => {
    const empty = updateStaffSchema.safeParse({ workHours: [] });
    expect(!empty.success && empty.error.issues[0]?.message).toBe(
      'חובה להגדיר לפחות יום עבודה אחד פעיל',
    );
    expect(
      updateStaffSchema.safeParse({
        workHours: [{ dayOfWeek: 7, startTime: '10:00', endTime: '18:00' }],
      }).success,
    ).toBe(false);
    expect(
      updateStaffSchema.safeParse({
        workHours: [{ dayOfWeek: 1, startTime: '9:00', endTime: '18:00' }],
      }).success,
    ).toBe(false);
  });

  it('keeps the old minimums for phone and portfolio link', () => {
    const phone = updateStaffSchema.safeParse({ phone: '12345' });
    expect(!phone.success && phone.error.issues[0]?.message).toBe(
      'מספר טלפון חייב להכיל לפחות 9 ספרות',
    );
    const link = updateStaffSchema.safeParse({ portfolioUrl: 'ab' });
    expect(!link.success && link.error.issues[0]?.message).toBe(
      'קישור לתיק עבודות או אינסטגרם',
    );
  });

  it('cannot clear the portfolio link: it is required for every member', () => {
    expect(updateStaffSchema.safeParse({ portfolioUrl: '' }).success).toBe(
      false,
    );
    expect(updateStaffSchema.safeParse({ portfolioUrl: null }).success).toBe(
      false,
    );
  });
});
