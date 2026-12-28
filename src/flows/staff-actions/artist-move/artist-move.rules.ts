// What a customer reads when a project with no appointment of theirs ahead goes to another artist, and what the team reads (BC-131).
// The customer's text is the bot's one voice (Roee, 2026-12-14): first person, few words, at most one emoji.

import { dayAndTime, type MoveLanguage } from '../../../domain/appointments/move-message/move-message.rules.js';

/** "יום שלישי, 12.1 בשעה 14:00" in studio time; the year only when it is not this one. */
export function slotText(start: Date, language: MoveLanguage, now = new Date()): string {
  const { day, time } = dayAndTime(start, language, now);
  const [weekday, date] = day.split(' ');
  return language === 'he' ? `יום ${weekday}, ${date} בשעה ${time}` : `${weekday}, ${date} at ${time}`;
}

const hello = (name: string | null, language: MoveLanguage) => {
  const first = name?.trim();
  if (language === 'he') return first ? `היי ${first}` : 'היי';
  return first ? `Hi ${first}` : 'Hi';
};

/** The whole piece has another artist; `next` is the nearest appointment that went with it. */
export function projectMovedText(input: { language: MoveLanguage; name: string | null; artistName: string; next: Date | null; now?: Date }): string {
  const { language, artistName } = input;
  const slot = input.next ? slotText(input.next, language, input.now) : null;
  const hi = hello(input.name, language);
  if (language === 'he') return `${hi}, עדכון קטן: מעכשיו ${artistName} מלווה את הקעקוע שלך${slot ? `, כולל התור ב${slot}` : ''}. כל שאר הפרטים נשארים כמו שהם 🖤`;
  return `${hi}, a small update: from now on ${artistName} is the artist for your tattoo${slot ? `, including your appointment on ${slot}` : ''}. Everything else stays the same 🖤`;
}

/** The team's notification of a project that changed hands. */
export function projectMovedNotice(input: { title: string; customerName: string; from: string | null; to: string; appointments: number }): { title: string; message: string } {
  const { appointments } = input;
  const what = input.title ? `הפרויקט "${input.title}" של ${input.customerName}` : `הפרויקט של ${input.customerName}`;
  const moved = input.from ? `עבר מ${input.from} ל${input.to}` : `שויך ל${input.to}`;
  const along = appointments === 0 ? '' : appointments === 1 ? ', יחד עם התור הפתוח שלו' : `, יחד עם ${appointments} התורים הפתוחים שלו`;
  return { title: 'פרויקט עבר למקעקע אחר', message: `${what} ${moved}${along}.` };
}

/** The appointments of a project the artist cannot take as they stand, each with its reason, for staff. */
export function conflictsText(conflicts: readonly { start: Date; reason: string }[], now = new Date()): string {
  return conflicts.map((c) => `${slotText(c.start, 'he', now)}: ${c.reason}`).join(' ');
}
