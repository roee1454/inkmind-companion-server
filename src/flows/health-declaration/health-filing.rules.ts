import {
  extractSourceFromSurveyAnswer,
  isSurveySourceQuestion,
} from '../../domain/customers/intake/attribution.rules.js';
import type { CustomerSource } from '../../domain/customers/intake/source.rules.js';
import type { HealthDeclarationFiling } from '../../domain/customers/health/health-declaration.rules.js';
import type { NormalizedHealthPayload } from './health-submission.rules.js';

function surveySource(payload: NormalizedHealthPayload): CustomerSource | null {
  for (const [key, value] of Object.entries(payload.rawAnswers ?? {})) {
    if (!isSurveySourceQuestion(key)) continue;
    const detected = extractSourceFromSurveyAnswer(value);
    if (detected !== 'unknown') return detected;
  }
  return null;
}

/** What the customer's record takes from a submitted form: the notes, the allergies and the source the survey names. */
export function toHealthFiling(
  payload: NormalizedHealthPayload,
): HealthDeclarationFiling {
  const notes =
    payload.notes ||
    [
      payload.idNumber ? `ת.ז: ${payload.idNumber}` : '',
      payload.medicalConditions
        ? `מצב רפואי: ${payload.medicalConditions}`
        : '',
      payload.medications ? `תרופות: ${payload.medications}` : '',
      payload.allergies ? `אלרגיות: ${payload.allergies}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  return {
    name: payload.name,
    phone: payload.phone,
    email: payload.email ?? null,
    notes,
    allergies: payload.allergies || null,
    formUrl: payload.formUrl || null,
    submittedAt: new Date(payload.submittedAt),
    answers: payload.rawAnswers,
    source: surveySource(payload),
  };
}
