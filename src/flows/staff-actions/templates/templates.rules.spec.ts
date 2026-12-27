import {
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

describe('retired templates', () => {
  it('hides the retired names', () => {
    expect(
      shouldExcludeTemplate({ name: 'waitlist_offer', language: 'he' }),
    ).toBe(true);
  });
});
