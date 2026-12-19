import { z } from 'zod';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function extractField(
  record: Record<string, unknown>,
  keys: string[],
): { value: string; matchedKey: string | null } {
  for (const k of keys) {
    if (record[k] != null && String(record[k]).trim() !== '') {
      return { value: String(record[k]).trim(), matchedKey: k };
    }
  }
  for (const [key, val] of Object.entries(record)) {
    if (val == null || String(val).trim() === '') continue;
    const lower = key.trim().toLowerCase();
    if (keys.some((k) => lower.includes(k.toLowerCase()))) {
      return { value: String(val).trim(), matchedKey: key };
    }
  }
  return { value: '', matchedKey: null };
}

function formatAnswer(val: unknown): string {
  if (val == null) return '';
  if (Array.isArray(val))
    return val
      .map((item) => String(item).trim())
      .filter(Boolean)
      .join(', ');
  if (typeof val === 'boolean') return val ? 'כן' : 'לא';
  return String(val).trim();
}

export interface NormalizedHealthPayload {
  name: string;
  phone: string;
  email?: string;
  notes: string;
  idNumber?: string;
  birthDate?: string;
  medicalConditions?: string;
  medications?: string;
  allergies?: string;
  isPregnantOrNursing?: string;
  alcoholOrDrugs24h?: string;
  signature?: string;
  termsAccepted: boolean;
  ageConfirmed: boolean;
  formUrl?: string;
  /** The token of the link the form was opened from: it names the health form and so the appointment (H5). */
  token?: string;
  submittedAt: string;
  rawAnswers: Record<string, unknown>;
}

const TOKEN_KEYS = new Set(['token', 'formtoken', 'form_token', 'מזהה']);

/** The link's token: a field of its own (a hidden form question), else the `token` parameter of the form URL. */
function tokenOf(record: Record<string, unknown>, formUrl: string | undefined): string | undefined {
  for (const [k, v] of Object.entries(record)) if (TOKEN_KEYS.has(k.trim().toLowerCase()) && typeof v === 'string' && v.trim()) return v.trim();
  if (!formUrl) return undefined;
  try {
    return new URL(formUrl).searchParams.get('token') || undefined;
  } catch {
    return undefined;
  }
}

const METADATA_KEYS = new Set([
  'token',
  'timestamp',
  'form_response_id',
  'formResponseId',
  'form_url',
  'formUrl',
  'rawAnswers',
  'raw_answers',
  'termsAccepted',
  'terms_accepted',
  'ageConfirmed',
  'age_confirmed',
]);

export function parseHealthSubmission(raw: unknown): NormalizedHealthPayload {
  const record: Record<string, unknown> =
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw);
          } catch {
            return {};
          }
        })()
      : raw && typeof raw === 'object'
        ? (raw as Record<string, unknown>)
        : {};

  const nameMatch = extractField(record, ['שם מלא', 'name', 'שם', 'full_name']);
  const phoneMatch = extractField(record, [
    'מספר טלפון נייד',
    'phone',
    'טלפון',
    'נייד',
  ]);

  const emailMatch = extractField(record, [
    'כתובת מייל',
    'כתובת אימייל',
    'אימייל',
    'מייל',
    'דוא"ל',
    'email',
    'e-mail',
  ]);
  const email = EMAIL_PATTERN.test(emailMatch.value)
    ? emailMatch.value.toLowerCase()
    : undefined;

  const consumedKeys = new Set<string>();
  if (email && emailMatch.matchedKey) consumedKeys.add(emailMatch.matchedKey);
  if (nameMatch.matchedKey) consumedKeys.add(nameMatch.matchedKey);
  if (phoneMatch.matchedKey) consumedKeys.add(phoneMatch.matchedKey);

  // Dynamically extract all other questions into formatted notes lines
  const notesLines: string[] = [];
  for (const [key, val] of Object.entries(record)) {
    if (consumedKeys.has(key) || METADATA_KEYS.has(key)) continue;
    const formatted = formatAnswer(val);
    if (formatted) {
      notesLines.push(`${key}: ${formatted}`);
    }
  }

  // Also support specific fields for backward compatibility
  const idNumber =
    extractField(record, ['תעודת זהות', 'ת.ז', 'ת"ז', 'idNumber', 'id_number'])
      .value || undefined;
  const birthDate =
    extractField(record, ['תאריך לידה', 'birthDate', 'birth_date', 'dob'])
      .value || undefined;
  const medicalConditions =
    extractField(record, [
      'האם אתה סובל מאחת מהבעיות הרפואיות הבאות?',
      'medicalConditions',
      'medical_conditions',
    ]).value || undefined;
  const medications =
    extractField(record, [
      'האם אתה נוטל תדרויות באופן קבוע או מדללי דם?',
      'האם אתה נוטל תרופות באופן קבוע או מדללי דם?',
      'medications',
    ]).value || undefined;
  const allergies =
    extractField(record, ['allergies', 'אלרגיות', 'רגישויות']).value ||
    undefined;
  const isPregnantOrNursing =
    extractField(record, [
      'האם את בהריון או תקופת הנקה?',
      'isPregnantOrNursing',
      'הריון',
      'הנקה',
    ]).value || undefined;
  const alcoholOrDrugs24h =
    extractField(record, [
      'האם השתמשת באלכוהול או בסמים ב-24 השעות האחרונות?',
      'alcoholOrDrugs24h',
      'אלכוהול',
      'סמים',
    ]).value || undefined;
  const signature =
    extractField(record, [
      'חתימה דיגיטלית או אישור הצהרה',
      'signature',
      'חתימה',
      'אישור הצהרה',
    ]).value || undefined;

  const ageConfirmed =
    record.ageConfirmed !== undefined
      ? Boolean(record.ageConfirmed)
      : record.age_confirmed !== undefined
        ? Boolean(record.age_confirmed)
        : true;

  const termsAccepted =
    record.termsAccepted !== undefined
      ? Boolean(record.termsAccepted)
      : record.terms_accepted !== undefined
        ? Boolean(record.terms_accepted)
        : true;

  const formUrl =
    extractField(record, ['formUrl', 'form_url']).value || undefined;
  const submittedAt =
    extractField(record, ['submittedAt', 'submitted_at', 'timestamp']).value ||
    new Date().toISOString();

  const rawAnswersObj = ((record.rawAnswers || record.raw_answers || record) ??
    {}) as Record<string, unknown>;
  const keysOrder = Object.keys(record).filter(
    (k) =>
      !METADATA_KEYS.has(k) &&
      k !== '_order' &&
      record[k] != null &&
      String(record[k]).trim() !== '',
  );
  const rawAnswers: Record<string, unknown> = {
    ...rawAnswersObj,
    _order: Array.isArray(rawAnswersObj._order)
      ? rawAnswersObj._order
      : keysOrder,
  };

  return {
    name: nameMatch.value,
    phone: phoneMatch.value,
    email,
    notes: notesLines.join('\n'),
    idNumber,
    birthDate,
    medicalConditions,
    medications,
    allergies,
    isPregnantOrNursing,
    alcoholOrDrugs24h,
    signature,
    ageConfirmed,
    termsAccepted,
    formUrl,
    token: tokenOf(record, formUrl),
    submittedAt,
    rawAnswers,
  };
}

export const healthDeclarationInputSchema: z.ZodType<NormalizedHealthPayload> =
  z.preprocess(
    (val: unknown) => {
      try {
        return parseHealthSubmission(val);
      } catch {
        return val;
      }
    },
    z.object({
      name: z.string().min(1, 'Name is required'),
      phone: z.string().min(1, 'Phone is required'),
      email: z.string().optional(),
      notes: z.string().default(''),
      idNumber: z.string().optional(),
      birthDate: z.string().optional(),
      medicalConditions: z.string().optional(),
      medications: z.string().optional(),
      allergies: z.string().optional(),
      isPregnantOrNursing: z.string().optional(),
      alcoholOrDrugs24h: z.string().optional(),
      signature: z.string().optional(),
      ageConfirmed: z.boolean().default(true),
      termsAccepted: z.boolean().default(true),
      formUrl: z.string().optional(),
      token: z.string().optional(),
      submittedAt: z.string().default(() => new Date().toISOString()),
      rawAnswers: z.record(z.string(), z.unknown()).default({}),
    }),
  );
