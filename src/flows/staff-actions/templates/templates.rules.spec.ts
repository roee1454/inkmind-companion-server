import {
  ENGINE_TEMPLATE_NAMES,
  TEMPLATE_CATALOG,
  isMetaSampleTemplate,
  parseTemplateParameters,
  shouldExcludeTemplate,
} from './templates.rules.js';

describe('parseTemplateParameters', () => {
  it('lists each distinct {{n}} once, in order, with known labels', () => {
    const params = parseTemplateParameters(
      'appointment_reminder_3d',
      'היי {{1}}, התור שלך ב{{2}} בשעה {{3}} אצל {{4}} ({{2}})',
      ['דנה', 'שלישי 24/10'],
    );
    expect(params.map((p) => p.index)).toEqual([1, 2, 3, 4]);
    expect(params[0]).toMatchObject({
      label: 'שם הלקוח/ה',
      placeholder: 'למשל: דנה',
      example: 'דנה',
    });
    expect(params[2].placeholder).toBe('ערך עבור {{3}}');
  });

  it('labels the parameters of an unknown template by their number', () => {
    expect(parseTemplateParameters('custom', 'שלום {{1}}')[0].label).toBe(
      'פרמטר {{1}}',
    );
  });
});

describe('shouldExcludeTemplate', () => {
  it("drops Meta's sample templates and en_US ones, keeps the studio's own", () => {
    expect(shouldExcludeTemplate({ name: 'hello_world', language: 'he' })).toBe(
      true,
    );
    expect(
      shouldExcludeTemplate({ name: 'sample_flight', language: 'he' }),
    ).toBe(true);
    expect(shouldExcludeTemplate({ name: 'x', language: 'en_US' })).toBe(true);
    expect(
      shouldExcludeTemplate({
        name: 'appointment_reminder_1d',
        language: 'he',
      }),
    ).toBe(false);
    expect(isMetaSampleTemplate('hello_world')).toBe(true);
  });
});

describe('TEMPLATE_CATALOG', () => {
  it('describes every template the bot engine sends, with one label per {{n}} the code fills', () => {
    for (const name of ENGINE_TEMPLATE_NAMES) {
      const info = TEMPLATE_CATALOG[name];
      expect(info, name).toBeDefined();
      expect(info!.label, name).not.toBe('');
      expect(info!.step, name).toBeGreaterThanOrEqual(1);
      expect(info!.step, name).toBeLessThanOrEqual(7);
    }
  });

  it('matches the parameter counts the engine sends', () => {
    const counts: Record<string, number> = {
      appointment_reminder_3d: 4,
      appointment_reminder_1d: 3,
      hold_reminder: 4,
      hold_released: 2,
      booking_nudge: 1,
      review_request: 2,
      healing_check_next_session: 1,
      waitlist_slot_held: 3,
      waitlist_request_closed: 1,
      waitlist_request_ended: 1,
    };
    expect(Object.keys(counts).sort()).toEqual(
      [...ENGINE_TEMPLATE_NAMES].sort(),
    );
    for (const [name, n] of Object.entries(counts))
      expect(TEMPLATE_CATALOG[name]!.paramLabels, name).toHaveLength(n);
  });

  it('hides the retired names', () => {
    expect(
      shouldExcludeTemplate({ name: 'waitlist_offer', language: 'he' }),
    ).toBe(true);
  });
});
