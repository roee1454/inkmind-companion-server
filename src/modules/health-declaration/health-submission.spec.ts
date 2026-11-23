import { describe, expect, it } from 'vitest';
import {
  extractPhoneCandidates,
  toCanonicalE164Phone,
} from '../../platform/common/phone/phone.js';
import {
  healthDeclarationInputSchema,
  isValidHealthWebhookSecret,
} from './health-submission.js';

/** Ported from health-declaration.test.ts (secret, phones, payload parsing). */
describe('the health declaration submission', () => {
  describe('Secret Verification (Constant-Time)', () => {
    it('accepts exact match', () => {
      expect(
        isValidHealthWebhookSecret('test-secret-123', 'test-secret-123'),
      ).toBe(true);
    });

    it('rejects wrong secret', () => {
      expect(
        isValidHealthWebhookSecret('wrong-secret', 'test-secret-123'),
      ).toBe(false);
    });

    it('rejects null or empty secret', () => {
      expect(isValidHealthWebhookSecret(null, 'test-secret-123')).toBe(false);
      expect(isValidHealthWebhookSecret('', 'test-secret-123')).toBe(false);
    });

    it('allows any request if no webhook secret is configured in env', () => {
      expect(isValidHealthWebhookSecret(null, '')).toBe(true);
      expect(isValidHealthWebhookSecret('', '')).toBe(true);
      expect(isValidHealthWebhookSecret('anything', '')).toBe(true);
      // Production never runs open.
      expect(isValidHealthWebhookSecret(null, '', true)).toBe(false);
    });
  });

  describe('Phone Normalization & Candidate Generation', () => {
    it('extracts Israeli local mobile candidates correctly', () => {
      const candidates = extractPhoneCandidates('050-123-4567');
      expect(candidates).toContain('+972501234567');
      expect(candidates).toContain('972501234567');
      expect(candidates).toContain('0501234567');
      expect(candidates).toContain('050-123-4567');
    });

    it('extracts international +972 candidates correctly', () => {
      const candidates = extractPhoneCandidates('+972528114746');
      expect(candidates).toContain('+972528114746');
      expect(candidates).toContain('972528114746');
      expect(candidates).toContain('0528114746');
    });

    it('converts to canonical E.164 with leading +', () => {
      expect(toCanonicalE164Phone('050-123-4567')).toBe('+972501234567');
      expect(toCanonicalE164Phone('+972528114746')).toBe('+972528114746');
      expect(toCanonicalE164Phone('972501112233')).toBe('+972501112233');
    });
  });

  describe('Payload Parsing (CamelCase & Snake_Case)', () => {
    it('parses snake_case Google Apps Script payload', () => {
      const input = {
        name: 'דניאל כהן',
        phone: '054-9988776',
        age_confirmed: true,
        allergies: 'לטקס, אלכוהול רפואי',
        medical_conditions: 'סוכרת סוג 1',
        medications: 'אינסולין',
        terms_accepted: true,
        form_response_id: 'resp_abc_123',
        form_url: 'https://docs.google.com/forms/d/e/viewform',
        submitted_at: '2026-09-17T12:00:00.000Z',
      };

      const parsed = healthDeclarationInputSchema.parse(input);
      expect(parsed.name).toBe('דניאל כהן');
      expect(parsed.phone).toBe('054-9988776');
      expect(parsed.allergies).toBe('לטקס, אלכוהול רפואי');
      expect(parsed.medicalConditions).toBe('סוכרת סוג 1');
      expect(parsed.formUrl).toBe('https://docs.google.com/forms/d/e/viewform');
    });

    it('parses camelCase payload', () => {
      const input = {
        name: 'שירה לוי',
        phone: '052-1122334',
        ageConfirmed: true,
        allergies: 'אין',
        medicalConditions: 'אין',
        medications: 'ללא',
      };

      const parsed = healthDeclarationInputSchema.parse(input);
      expect(parsed.name).toBe('שירה לוי');
      expect(parsed.allergies).toBe('אין');
    });

    it('parses Hebrew Google Form webhook payload with exact studio questions', () => {
      const googleFormSubmission = {
        'שם מלא': 'ישראל ישראלי',
        'תעודת זהות': '123456789',
        'סוג השאלה': 'כללי',
        'מספר טלפון נייד': '050-1234567',
        'תאריך לידה': '01/01/1995',
        'האם אתה סובל מאחת מהבעיות הרפואיות הבאות?': 'סוכרת, אפילפסיה',
        'האם אתה נוטל תדרויות באופן קבוע או מדללי דם?': 'אספירין',
        'האם את בהריון או תקופת הנקה?': 'לא',
        'האם השתמשת באלכוהול או בסמים ב-24 השעות האחרונות?': 'לא',
        'חתימה דיגיטלית או אישור הצהרה': 'מאשר/ת',
      };

      const parsed = healthDeclarationInputSchema.parse(googleFormSubmission);
      expect(parsed.name).toBe('ישראל ישראלי');
      expect(parsed.phone).toBe('050-1234567');
      expect(parsed.idNumber).toBe('123456789');
      expect(parsed.birthDate).toBe('01/01/1995');
      expect(parsed.medicalConditions).toBe('סוכרת, אפילפסיה');
      expect(parsed.medications).toBe('אספירין');
      expect(parsed.isPregnantOrNursing).toBe('לא');
      expect(parsed.alcoholOrDrugs24h).toBe('לא');
      expect(parsed.signature).toBe('מאשר/ת');
      expect(parsed.termsAccepted).toBe(true);
    });

    it('parses real submission with array response (Checkbox) and builds notes dynamically', () => {
      const realSubmission = {
        'שם מלא': 'רואי חיילי',
        'תעודת זהות': '214650590',
        'מספר טלפון נייד': '0527051611',
        'תאריך לידה': '2004-10-24',
        'האם אתה סובל מאחת מהבעיות הרפואיות הבאות?': ['אין מן האמור לעיל'],
        'האם אתה נוטל תדרויות באופן קבוע או מדללי דם?': 'לא',
        'האם השתמשת באלכוהול או בסמים ב-24 השעות האחרונות?': 'לא',
        'חתימה דיגיטלית או אישור הצהרה': 'רואי חיילי',
        timestamp: '2026-09-22T15:38:06.232Z',
        form_response_id: '2_ABaOnuf6oqYudE6rEFNVOc5fNlNqiF8u8YCTlOz',
        form_url: 'https://docs.google.com/forms/viewform',
      };

      const parsed = healthDeclarationInputSchema.parse(realSubmission);
      expect(parsed.name).toBe('רואי חיילי');
      expect(parsed.phone).toBe('0527051611');
      expect(parsed.notes).toContain('תעודת זהות: 214650590');
      expect(parsed.notes).toContain(
        'האם אתה סובל מאחת מהבעיות הרפואיות הבאות?: אין מן האמור לעיל',
      );
      expect(parsed.notes).toContain(
        'האם אתה נוטל תדרויות באופן קבוע או מדללי דם?: לא',
      );
      expect(parsed.notes).toContain(
        'חתימה דיגיטלית או אישור הצהרה: רואי חיילי',
      );
    });

    it('handles zero-code dynamic questions without any code changes', () => {
      const futureSubmission = {
        'שם מלא': 'דן ארז',
        'מספר טלפון נייד': '050-9988776',
        'האם יש לך קעקועים קודמים?': 'כן, שניים',
        'אזורים רגישים': ['צוואר', 'צלעות'],
      };

      const parsed = healthDeclarationInputSchema.parse(futureSubmission);
      expect(parsed.name).toBe('דן ארז');
      expect(parsed.phone).toBe('050-9988776');
      expect(parsed.notes).toContain('האם יש לך קעקועים קודמים?: כן, שניים');
      expect(parsed.notes).toContain('אזורים רגישים: צוואר, צלעות');
    });
  });
});
