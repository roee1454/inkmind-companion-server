// What a customer and the team read when an appointment or a project goes to another artist (BC-131).
// The customer's text is the bot's one voice (Roee, 2026-12-14): first person, few words, at most one emoji.

export type MoveLanguage = 'he' | 'en';

const DAYS = {
  he: ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'],
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
} as const;

/** "יום שלישי, 12.1 בשעה 14:00" in studio time (the process runs in the studio timezone); the year only when it is not this one. */
export function slotText(start: Date, language: MoveLanguage, now = new Date()): string {
  const date = `${start.getDate()}.${start.getMonth() + 1}${start.getFullYear() === now.getFullYear() ? '' : `.${start.getFullYear()}`}`;
  const time = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;
  const day = DAYS[language][start.getDay()]!;
  return language === 'he' ? `יום ${day}, ${date} בשעה ${time}` : `${day}, ${date} at ${time}`;
}

const hello = (name: string | null, language: MoveLanguage) => {
  const first = name?.trim();
  if (language === 'he') return first ? `היי ${first}` : 'היי';
  return first ? `Hi ${first}` : 'Hi';
};

/** The appointment has another artist; `timeChanged` when it also moved to another time in the same step. */
export function appointmentMovedText(input: { language: MoveLanguage; name: string | null; artistName: string; start: Date; timeChanged: boolean; now?: Date }): string {
  const { language, artistName } = input;
  const slot = slotText(input.start, language, input.now);
  const hi = hello(input.name, language);
  if (language === 'he')
    return input.timeChanged
      ? `${hi}, עדכון לגבי התור שלך: הוא עבר ל${slot}, עם ${artistName}. כל שאר הפרטים נשארים כמו שהם 🖤`
      : `${hi}, עדכון קטן לגבי התור שלך ב${slot}: הוא יהיה עם ${artistName}. כל שאר הפרטים נשארים כמו שהם 🖤`;
  return input.timeChanged
    ? `${hi}, an update about your appointment: it moved to ${slot}, with ${artistName}. Everything else stays the same 🖤`
    : `${hi}, a small update about your appointment on ${slot}: it will be with ${artistName}. Everything else stays the same 🖤`;
}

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
