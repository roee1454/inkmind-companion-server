import type { TemplateComponent } from '../../../integrations/whatsapp/whatsapp.client.js';

/**
 * The lifecycle's messages to customers, and the Meta template each one falls back to when the
 * 24-hour window is closed (docs/projects-payments/meta-templates.md lists them for approval).
 * The template's body variables are listed with it; the free text and the template say the same.
 */
export interface LifecycleMessage {
  body: string;
  templateName: string;
  templateComponents: TemplateComponent[];
}

function bodyParams(...values: string[]): TemplateComponent[] {
  return [
    {
      type: 'body',
      parameters: values.map((text) => ({ type: 'text', text })),
    },
  ];
}

function greetingName(name: string | null): string {
  return name?.trim() || 'לקוח/ה יקר/ה';
}

/** A few days after a consultation with nothing booked. */
export function consultationFollowupMessage(input: {
  name: string | null;
  artistName: string | null;
}): LifecycleMessage {
  const name = input.name?.trim() ? ` ${input.name.trim()}` : '';
  const artist = input.artistName?.trim()
    ? ` עם ${input.artistName.trim()}`
    : '';
  return {
    // The bot's one voice (Roee, 2026-12-14): first person singular, no slash forms.
    body: [`היי${name} ✨ איך היה בפגישת הייעוץ${artist}?`, 'אם בא לך לקבוע את הקעקוע, אפשר לכתוב לי כאן ואמצא מועד 🖤'].join('\n'),
    templateName: 'consultation_followup',
    templateComponents: bodyParams(greetingName(input.name)),
  };
}
