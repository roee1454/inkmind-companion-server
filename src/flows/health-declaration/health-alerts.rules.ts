import { formatValue, isNegative } from '../../domain/customers/health/health-answers.rules.js';

export interface MedicalAlert {
  id: string;
  label: string;
  detail?: string;
  severity: 'danger' | 'warning' | 'info';
}

/**
 * Extracts critical medical alerts from answers, medical notes, or allergies.
 * Pure deterministic domain function.
 */
export function extractMedicalAlerts(params: {
  answers?: Record<string, unknown> | null;
  medicalNotes?: string | null;
  allergies?: string | null;
}): MedicalAlert[] {
  const alerts: MedicalAlert[] = [];
  const answers = params.answers || {};

  // 1. Check direct allergies
  if (params.allergies && !isNegative(params.allergies)) {
    alerts.push({
      id: 'allergies',
      label: 'אלרגיות ידועות',
      detail: params.allergies.trim(),
      severity: 'warning',
    });
  }

  // 2. Iterate through answers to find specific medical concerns
  for (const [key, value] of Object.entries(answers)) {
    if (isNegative(value)) continue;

    const formatted = formatValue(value);
    const keyLower = key.toLowerCase();

    // Blood thinners / medications
    if (
      key.includes('תרופות') ||
      key.includes('תדרויות') ||
      key.includes('מדללי דם') ||
      keyLower.includes('medication')
    ) {
      alerts.push({
        id: 'medications',
        label: 'נוטל תרופות קבועות / מדללי דם',
        detail: formatted,
        severity: 'danger',
      });
      continue;
    }

    // Alcohol or drugs in last 24h
    if (
      key.includes('אלכוהול') ||
      key.includes('סמים') ||
      key.includes('24') ||
      keyLower.includes('alcohol') ||
      keyLower.includes('drug')
    ) {
      alerts.push({
        id: 'substances',
        label: 'שימוש באלכוהול או סמים ב-24 שעות האחרונות',
        detail: formatted,
        severity: 'danger',
      });
      continue;
    }

    // Pregnancy / nursing
    if (
      key.includes('הריון') ||
      key.includes('הנקה') ||
      keyLower.includes('pregnant') ||
      keyLower.includes('nursing')
    ) {
      alerts.push({
        id: 'pregnancy',
        label: 'הריון או תקופת הנקה',
        detail: formatted,
        severity: 'danger',
      });
      continue;
    }

    // Medical conditions
    if (
      key.includes('בעיות הרפואיות') ||
      key.includes('מצב רפואי') ||
      keyLower.includes('condition') ||
      keyLower.includes('medical')
    ) {
      alerts.push({
        id: 'medical_conditions',
        label: 'בעיות רפואיות שדווחו',
        detail: formatted,
        severity: 'warning',
      });
      continue;
    }

    // Allergies question if inside answers
    if (
      key.includes('אלרגיה') ||
      key.includes('אלרגיות') ||
      keyLower.includes('allerg')
    ) {
      if (!alerts.some((a) => a.id === 'allergies')) {
        alerts.push({
          id: 'allergies',
          label: 'אלרגיות מדווחות',
          detail: formatted,
          severity: 'warning',
        });
      }
      continue;
    }
  }

  // Fallback: If no answers object was available, parse medicalNotes lines
  if (alerts.length === 0 && params.medicalNotes) {
    const lines = params.medicalNotes
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const q = line.slice(0, colonIdx).trim();
      const a = line.slice(colonIdx + 1).trim();

      if (isNegative(a)) continue;

      if (q.includes('תרופות') || q.includes('מדללי דם')) {
        alerts.push({
          id: 'medications',
          label: 'נוטל תרופות קבועות / מדללי דם',
          detail: a,
          severity: 'danger',
        });
      } else if (q.includes('אלכוהול') || q.includes('סמים')) {
        alerts.push({
          id: 'substances',
          label: 'שימוש באלכוהול או סמים ב-24 שעות האחרונות',
          detail: a,
          severity: 'danger',
        });
      } else if (q.includes('הריון') || q.includes('הנקה')) {
        alerts.push({
          id: 'pregnancy',
          label: 'הריון או תקופת הנקה',
          detail: a,
          severity: 'danger',
        });
      } else if (q.includes('בעיות הרפואיות')) {
        alerts.push({
          id: 'medical_conditions',
          label: 'בעיות רפואיות שדווחו',
          detail: a,
          severity: 'warning',
        });
      }
    }
  }

  return alerts;
}
