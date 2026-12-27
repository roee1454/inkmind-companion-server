import { describe, expect, it } from 'vitest';
import { welcomeText, withoutHello } from './welcome.rules.js';

describe('the welcome (BC-185)', () => {
  it('is the owner\'s sentence, in the feminine only for a customer known to be a woman', () => {
    expect(welcomeText(null, 'he')).toBe('ברוך הבא לINKMIND קעקועים');
    expect(welcomeText('male', 'he')).toBe('ברוך הבא לINKMIND קעקועים');
    expect(welcomeText('female', 'he')).toBe('ברוכה הבאה לINKMIND קעקועים');
    expect(welcomeText('female', 'en')).toBe('Welcome to INKMIND Tattoos');
  });

  it.each([
    [['היי ✨ מה בא לך לעשות?'], ['מה בא לך לעשות?']],
    [['היי ✨', 'ישר תור לקעקוע?'], ['ישר תור לקעקוע?']],
    [['היי, ברוכה הבאה לסטודיו, מה הרעיון?'], ['מה הרעיון?']],
    [['ברוך הבא לINKMIND קעקועים!', 'מה הרעיון?'], ['מה הרעיון?']],
    [['היידה, מה הרעיון?', 'היי'], ['היידה, מה הרעיון?', 'היי']],
    [['היי'], ['היי']],
  ])('takes a second greeting off %j', (messages, left) => {
    expect(withoutHello(messages)).toEqual(left);
  });
});
