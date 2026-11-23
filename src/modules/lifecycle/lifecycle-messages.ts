import { locationLine } from '../settings/studio-copy.js';
import type { TemplateComponent } from '../../integrations/whatsapp/whatsapp.client.js';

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

/** Late in the healing period of a session; between sessions it also invites booking the next one. */
export function healingCheckMessage(input: {
  name: string | null;
  inviteNextSession: boolean;
}): LifecycleMessage {
  const name = input.name?.trim() ? ` ${input.name.trim()}` : '';
  const lines = [
    `היי${name}! עבר זמן מאז הסשן שלך בסטודיו 💫`,
    '',
    'איך הקעקוע החלים? הכל מרגיש רגוע וטוב?',
    'נשמח אם תשלח/י לנו תמונה של התוצאה ✨',
    input.inviteNextSession
      ? 'וכשתרגיש/י מוכן/ה, נשמח לקבוע את הסשן הבא. אפשר פשוט לכתוב כאן.'
      : 'ואנחנו כאן לכל שאלה.',
  ];
  return {
    body: lines.join('\n'),
    templateName: input.inviteNextSession
      ? 'healing_check_next_session'
      : 'healing_check',
    templateComponents: bodyParams(greetingName(input.name)),
  };
}

/** At the end of a project, when the studio asks for reviews directly. */
export function reviewRequestMessage(input: {
  name: string | null;
  studioName: string;
  googleReviewLink: string | null;
  easyReviewLink: string | null;
}): LifecycleMessage {
  const links = [
    input.googleReviewLink
      ? `לחוות דעת בגוגל: ${input.googleReviewLink}`
      : null,
    input.easyReviewLink ? `ובאיזי: ${input.easyReviewLink}` : null,
  ].filter((line): line is string => line !== null);
  const lines = [
    `תודה רבה שבחרת ב${input.studioName}! 💫`,
    'נשמח אם תשתף/י אותנו בחוויה ותעזור/י לנו להגיע ללקוחות חדשים.',
    ...links,
    '',
    'תודה על הזמן והפרגון, מצפים לראות אותך שוב!',
  ];
  return {
    body: lines.join('\n'),
    templateName: 'review_request',
    templateComponents: bodyParams(
      greetingName(input.name),
      input.googleReviewLink ?? '',
    ),
  };
}

/** At the end of a project, when the studio asks for a 1–10 score first. */
export function npsRequestMessage(input: {
  name: string | null;
  studioName: string;
}): LifecycleMessage {
  const name = input.name?.trim() ? ` ${input.name.trim()}` : '';
  return {
    body: [
      `היי${name}! העבודה שלנו יחד הסתיימה, תודה שבחרת ב${input.studioName} 💫`,
      '',
      'שאלה קצרה: בסולם 1 עד 10, כמה סביר שתמליץ/י עלינו לחבר/ה?',
      'אפשר פשוט לענות במספר.',
    ].join('\n'),
    templateName: 'nps_request',
    templateComponents: bodyParams(greetingName(input.name)),
  };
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
    body: [
      `היי${name}! איך היה בפגישת הייעוץ${artist}? ✨`,
      'אם תרצה/י, נשמח לקבוע את הקעקוע. אפשר פשוט לכתוב כאן ונמצא מועד.',
    ].join('\n'),
    templateName: 'consultation_followup',
    templateComponents: bodyParams(greetingName(input.name)),
  };
}

/** Three days before a confirmed appointment. */
export function reminder3DaysMessage(input: {
  name: string | null;
  artistName: string;
  /** 'לפגישת סקיצה' or 'לקעקוע' */
  typeLabel: string;
  dayName: string;
  dateStr: string;
  timeStr: string;
  locationText: string;
}): LifecycleMessage {
  return {
    body: [
      `היי ${input.name || ''}! מתרגשים לקראת המפגש בעוד 3 ימים! ✨`,
      '',
      `🗓 מתי: יום ${input.dayName} ה-${input.dateStr} בשעה ${input.timeStr} אצל ${input.artistName}`,
      `🎨 סוג התור: ${input.typeLabel}`,
      locationLine(input.locationText),
      '',
      'אם צריך לעדכן משהו מראש, אנחנו כאן תמיד לכל שאלה.',
    ].join('\n'),
    templateName: 'appointment_reminder_3d',
    templateComponents: bodyParams(
      greetingName(input.name),
      `${input.dayName} ה-${input.dateStr}`,
      input.timeStr,
      input.artistName,
    ),
  };
}

/** The day before a confirmed appointment. */
export function reminder1DayMessage(input: {
  name: string | null;
  artistName: string;
  typeLabel: string;
  timeStr: string;
  locationText: string;
}): LifecycleMessage {
  return {
    body: [
      `תזכורת! יש לך תור ${input.typeLabel} מחר בשעה ${input.timeStr} אצל ${input.artistName} 🎉`,
      '',
      locationLine(input.locationText),
      '',
      '💡 כמה טיפים חשובים לקראת מחר:',
      '• לאכול ארוחה טובה ולשתות מספיק מים לפני ההגעה.',
      '• לישון טוב בלילה ולהימנע מצריכת אלכוהול וסמים.',
      '• להגיע בבגדים נוחים שמתאימים למיקום הקעקוע.',
      '',
      'יש לאשר שקיבלתם את ההודעה 👍🏽',
      '',
      'כאן לכל שאלה,',
      'צוות אינק מיינד ⚡️',
    ].join('\n'),
    templateName: 'appointment_reminder_1d',
    templateComponents: bodyParams(
      greetingName(input.name),
      input.timeStr,
      input.artistName,
    ),
  };
}

/** Once, about 20 hours after a customer stopped answering mid-booking (free text, inside the 24-hour window). */
export function stalledNudgeText(name: string | null): string {
  const greeting = name ? ` ${name}` : '';
  return `היי${greeting}! ראינו שעצרנו באמצע התיאום. עדיין רלוונטי לבדוק מועדים או להמשיך? נשמח לעזור מאיפה שעצרנו :)`;
}
