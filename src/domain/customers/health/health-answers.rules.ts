export type HealthDeclarationAnswers = Record<
  string,
  string | number | boolean | null | string[]
>;

export interface QuestionAnswerItem {
  question: string;
  answer: string;
  isAlert?: boolean;
}

const NEGATIVE_VALUES = new Set([
  'לא',
  'אין',
  'אין מן האמור לעיל',
  'none',
  'no',
  'false',
  'n/a',
  '-',
  'אין משהו מיוחד',
  'אין אלרגיות',
  'ללא',
]);

export function isNegative(val: unknown): boolean {
  if (val == null) return true;
  if (typeof val === 'boolean') return !val;
  if (Array.isArray(val)) {
    if (val.length === 0) return true;
    return val.every((item) => isNegative(item));
  }
  const clean = String(val).trim().toLowerCase();
  return clean === '' || NEGATIVE_VALUES.has(clean);
}

export function formatValue(val: unknown): string {
  if (val == null) return '';
  if (Array.isArray(val)) {
    return val
      .map((v) => String(v).trim())
      .filter(Boolean)
      .join(', ');
  }
  return String(val).trim();
}

/**
 * Builds a clean list of questions and answers for display in the UI.
 */
export function buildQuestionAnswerList(params: {
  answers?: Record<string, unknown> | null;
  medicalNotes?: string | null;
}): QuestionAnswerItem[] {
  const result: QuestionAnswerItem[] = [];
  const answers = params.answers || {};

  // Metadata keys to exclude from display
  const ignoredKeys = new Set([
    'timestamp',
    'form_response_id',
    'form_url',
    'formresponseid',
    'formurl',
    '_order',
    'rawanswers',
    'termsaccepted',
    'ageconfirmed',
  ]);

  // If we have structured answers
  for (const [key, value] of Object.entries(answers)) {
    if (ignoredKeys.has(key.toLowerCase().trim())) continue;
    const formatted = formatValue(value);
    if (!formatted) continue;

    const negative = isNegative(value);
    const isAlert =
      !negative &&
      (key.includes('תרופות') ||
        key.includes('תדרויות') ||
        key.includes('מדללי דם') ||
        key.includes('סמים') ||
        key.includes('אלכוהול') ||
        key.includes('הריון') ||
        key.includes('הנקה') ||
        key.includes('בעיות') ||
        key.includes('אלרג'));

    result.push({
      question: key,
      answer: formatted,
      isAlert,
    });
  }

  // If no answers object, parse medicalNotes lines
  if (result.length === 0 && params.medicalNotes) {
    const lines = params.medicalNotes
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) {
        result.push({ question: 'הערה', answer: line });
      } else {
        const q = line.slice(0, colonIdx).trim();
        const a = line.slice(colonIdx + 1).trim();
        const negative = isNegative(a);
        const isAlert =
          !negative &&
          (q.includes('תרופות') ||
            q.includes('תדרויות') ||
            q.includes('מדללי דם') ||
            q.includes('סמים') ||
            q.includes('אלכוהול') ||
            q.includes('הריון') ||
            q.includes('הנקה') ||
            q.includes('בעיות') ||
            q.includes('אלרג'));
        result.push({
          question: q,
          answer: a,
          isAlert,
        });
      }
    }
  }

  // Sort questions to guarantee exact webhook arrival order or canonical studio order
  const explicitOrder = Array.isArray(answers._order)
    ? (answers._order as string[])
    : null;

  if (explicitOrder) {
    result.sort((a, b) => {
      const idxA = explicitOrder.indexOf(a.question);
      const idxB = explicitOrder.indexOf(b.question);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      if (idxA !== -1) return -1;
      if (idxB !== -1) return 1;
      return 0;
    });
  } else {
    const CANONICAL_PATTERNS = [
      ['שם מלא', 'שם', 'name', 'full_name'],
      ['תעודת זהות', 'ת.ז', 'ת"ז', 'idnumber', 'id_number'],
      ['מספר טלפון נייד', 'טלפון', 'נייד', 'phone'],
      ['תאריך לידה', 'תאריך', 'birthdate', 'birth_date', 'dob'],
      [
        'סובל מאחת מהבעיות',
        'בעיות רפואיות',
        'medical_conditions',
        'conditions',
      ],
      ['תרופות', 'תדרויות', 'מדללי דם', 'medications'],
      ['הריון', 'הנקה', 'pregnant', 'nursing'],
      ['אלכוהול', 'סמים', '24 שעות', 'alcohol', 'drugs'],
      ['אלרגיה', 'אלרגיות', 'allergies'],
    ];

    const getScore = (question: string): number => {
      const lower = question.toLowerCase();
      if (
        lower.includes('חתימה') ||
        lower.includes('אישור הצהרה') ||
        lower.includes('signature')
      ) {
        return 999;
      }
      for (let i = 0; i < CANONICAL_PATTERNS.length; i++) {
        const patterns = CANONICAL_PATTERNS[i];
        if (patterns && patterns.some((pattern) => lower.includes(pattern))) {
          return i;
        }
      }
      return 100; // Custom unknown questions placed between standard questions and signature
    };

    result.sort((a, b) => getScore(a.question) - getScore(b.question));
  }

  return result;
}
