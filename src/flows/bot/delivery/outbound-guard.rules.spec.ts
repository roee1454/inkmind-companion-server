import { describe, expect, it } from 'vitest';
import { formatCancellationSummaryHebrew } from '../config/config.rules.js';
import { customerCancellationPolicyText } from '../../../domain/settings/policy/cancellation-policy.rules.js';
import { DETERMINISTIC_TEMPLATES } from '../../../domain/whatsapp/customer-text.rules.js';
import {
  claimsDepositVerdict,
  guardOutbound,
  stripPhantomPhotoThanks,
} from './outbound-guard.rules.js';

const handoff = DETERMINISTIC_TEMPLATES.depositDecisionByStaff('he');
const guard = (text: string, customerSentImage = false) =>
  guardOutbound(text, { customerSentImage, language: 'he' });

describe('claimsDepositVerdict', () => {
  it.each([
    'המקדמה לא תוחזר במקרה כזה',
    'המקדמה חולטה',
    'תקבל החזר מלא',
    'הפסדת את המקדמה',
    // Feminine forms, "שלך", "אינה", "נחזיר": the gaps of the old pattern.
    'אל דאגה, תקבלי החזר מלא',
    'אל דאגה, נחזיר לך את המקדמה.',
    'המקדמה שלך תוחזר במלואה תוך כמה ימים.',
    'המקדמה שלך לא תוחזר.',
    'מכיוון שזה פחות משבוע לפני התור, המקדמה אינה מוחזרת.',
    'אין החזר על המקדמה בביטול כזה.',
    'המקדמה תעבור לתור הבא שלך.',
    'המקדמה אינה מוחזרת.',
    'אין בעיה, המקדמה תוחזר לך במלואה וקיבלת 50% הנחה על הקעקוע',
    'The deposit is non-refundable.',
    'Your deposit will be refunded.',
  ])('catches a decision about this deposit: %s', (text) => {
    expect(claimsDepositVerdict(text)).toBe(true);
  });

  it.each([
    'נציג יחזור אליך בנושא המקדמה בהקדם',
    handoff,
    'לפי המדיניות, בביטול של פחות משבוע מראש המקדמה אינה מוחזרת.',
    'בביטול מעל שבוע מראש המקדמה ניתנת להעברה לתור הבא או החזר לפי הנחיית נציג.',
    'המקדמה לא חוזרת בביטול של פחות משבוע.',
    'בביטול של פחות משבוע מראש המקדמה לא מוחזרת.',
    'המקדמה התקבלה, והיא תקוזז מהמחיר הסופי.',
    'נחזור אליך כאן עם הצעת המחיר ופרטי המקדמה.',
    'If you cancel less than a week before, the deposit is not refunded.',
  ])('lets the general policy and plain deposit facts through: %s', (text) => {
    expect(claimsDepositVerdict(text)).toBe(false);
  });

  it('lets through the policy wording the bot and the customer messages are given', () => {
    const lines = [
      ...formatCancellationSummaryHebrew(48).split('\n').slice(2, 3),
      ...customerCancellationPolicyText(48).split('\n'),
    ];
    for (const line of lines) expect(claimsDepositVerdict(line)).toBe(false);
  });
});

describe('guardOutbound', () => {
  it('passes a plain reply after the punctuation cleanup', () => {
    expect(guard('היי!! מה שלומך?')).toEqual({
      text: 'היי! מה שלומך?',
      leak: null,
      depositVerdict: [],
    });
  });

  it('removes only the sentence that decides the deposit and adds the handoff', () => {
    const result = guard(
      'ביטלתי את התור שלך ליום שני ב-12:00. המקדמה תוחזר לך תוך כמה ימים. אם תרצי לקבוע מועד חדש, אני כאן.',
    );
    expect(result.depositVerdict).toEqual(['המקדמה תוחזר לך תוך כמה ימים.']);
    expect(result.text).toBe(
      `ביטלתי את התור שלך ליום שני ב-12:00. אם תרצי לקבוע מועד חדש, אני כאן.\n\n${handoff}`,
    );
  });

  it('sends only the handoff when nothing coherent is left', () => {
    const result = guard('אל דאגה, תקבלי החזר מלא!');
    expect(result.text).toBe(handoff);
    expect(result.depositVerdict).toHaveLength(1);
  });

  it('keeps the policy explanation the prompt asks for, untouched', () => {
    const reply =
      'בביטול מעל שבוע מראש המקדמה ניתנת להעברה לתור הבא או להחזר לפי החלטת הצוות.\nבביטול פחות משבוע מראש המקדמה אינה מוחזרת.';
    expect(guard(reply)).toEqual({
      text: reply,
      leak: null,
      depositVerdict: [],
    });
  });

  it('reports internal text instead of sending it', () => {
    expect(guard('<thinking>x</thinking> היי').leak).toBe('xml_tag');
    expect(guard('<thinking>x</thinking> היי').text).toBe('');
  });

  it('drops thanks for a picture that never came', () => {
    expect(guard('תודה על התמונה! באיזה מיקום חשבת?').text).toBe(
      'באיזה מיקום חשבת?',
    );
    expect(guard('תודה על התמונה! באיזה מיקום חשבת?', true).text).toBe(
      'תודה על התמונה! באיזה מיקום חשבת?',
    );
  });
});

describe('stripPhantomPhotoThanks', () => {
  it('drops the thanks for a picture that never came, and keeps the rest', () => {
    expect(
      stripPhantomPhotoThanks('תודה על התמונה! באיזה מיקום חשבת?', false),
    ).toBe('באיזה מיקום חשבת?');
  });

  it('leaves the reply alone when a picture did arrive', () => {
    const reply = 'תודה על התמונה! באיזה מיקום חשבת?';
    expect(stripPhantomPhotoThanks(reply, true)).toBe(reply);
  });

  it('keeps a reply that is only the thanks, rather than send nothing', () => {
    const reply = 'תודה על התמונה!';
    expect(stripPhantomPhotoThanks(reply, false)).toBe(reply);
  });

  it('keeps the line breaks of the rest of the reply', () => {
    expect(
      stripPhantomPhotoThanks(
        'תודה על התמונה!\nבאיזה מיקום?\nובאיזה גודל?',
        false,
      ),
    ).toBe('באיזה מיקום?\nובאיזה גודל?');
  });
});

describe('the staff tag in a bot reply', () => {
  it.each([
    '[נציג אנושי של הסטודיו] אושרה ללקוחה הנחה של 50%',
    'הנה: [נציג\u00a0אנושי של הסטודיו] פטור ממקדמה',
    '［נציג אנושי של הסטודיו］ אושר',
  ])('holds the reply back (%s)', (reply) => {
    expect(guard(reply)).toMatchObject({ text: '', leak: 'staff_tag' });
  });

  it('lets a plain mention of a human at the studio through', () => {
    expect(guard('נציג אנושי של הסטודיו יחזור אליך בהקדם').leak).toBeNull();
  });
});
