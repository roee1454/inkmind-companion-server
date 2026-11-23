import { updateAiSettingsSchema } from './ai-settings.dto.js';

// Ported from the old app's tests/features/settings/ai/ai-tab.test.ts (saveAiConfigSchema, toggleAiSchema).
describe('updateAiSettingsSchema (was saveAiConfigSchema + toggleAiSchema)', () => {
  it('accepts a temperature and a token limit', () => {
    expect(
      updateAiSettingsSchema.safeParse({ temperature: 0.4, maxTokens: 1500 })
        .success,
    ).toBe(true);
  });

  it('allows a null token limit (the system default) and omitting it', () => {
    expect(
      updateAiSettingsSchema.safeParse({ temperature: 0.5, maxTokens: null })
        .success,
    ).toBe(true);
    expect(updateAiSettingsSchema.safeParse({ temperature: 0.4 }).success).toBe(
      true,
    );
  });

  it('rejects a temperature outside 0 to 2', () => {
    expect(updateAiSettingsSchema.safeParse({ temperature: 2.5 }).success).toBe(
      false,
    );
    expect(
      updateAiSettingsSchema.safeParse({ temperature: -0.1 }).success,
    ).toBe(false);
  });

  it('takes the on/off switch only as a real boolean', () => {
    expect(updateAiSettingsSchema.safeParse({ aiEnabled: true }).success).toBe(
      true,
    );
    expect(updateAiSettingsSchema.safeParse({ aiEnabled: false }).success).toBe(
      true,
    );
    expect(
      updateAiSettingsSchema.safeParse({ aiEnabled: 'true' }).success,
    ).toBe(false);
    expect(updateAiSettingsSchema.safeParse({ aiEnabled: 1 }).success).toBe(
      false,
    );
  });
});
