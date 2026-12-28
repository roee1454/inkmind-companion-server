import type { BotLanguage } from '../../../generated/prisma/enums.js';
import type { TemplateComponent } from '../../../integrations/whatsapp/whatsapp.client.js';

/**
 * The lifecycle's messages to customers, and the Meta template each one falls back to when the
 * 24-hour window is closed (docs/projects-payments/meta-templates.md lists them for approval).
 * The template's body variables are listed with it; the free text and the template say the same.
 */
export interface LifecycleMessage {
  /** The language of the text, and of the template that stands in for it. */
  language: BotLanguage;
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

function greetingName(name: string | null, language: BotLanguage): string {
  return name?.trim() || (language === 'en' ? 'there' : 'לקוח/ה יקר/ה');
}

/** A few days after a consultation with nothing booked. */
export function consultationFollowupMessage(input: {
  name: string | null;
  artistName: string | null;
  language: BotLanguage;
}): LifecycleMessage {
  const { language } = input;
  const name = input.name?.trim() ? ` ${input.name.trim()}` : '';
  const artist = input.artistName?.trim();
  // The bot's one voice (Roee, 2026-12-14): first person singular, no slash forms.
  const lines =
    language === 'en'
      ? [`Hi${name} ✨ How was the consultation${artist ? ` with ${artist}` : ''}?`, "If you'd like to book the tattoo, write to me here and I'll find a time 🖤"]
      : [`היי${name} ✨ איך היה בפגישת הייעוץ${artist ? ` עם ${artist}` : ''}?`, 'אם בא לך לקבוע את הקעקוע, אפשר לכתוב לי כאן ואמצא מועד 🖤'];
  return {
    language,
    body: lines.join('\n'),
    templateName: 'consultation_followup',
    templateComponents: bodyParams(greetingName(input.name, language)),
  };
}
