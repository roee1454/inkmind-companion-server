import { z } from 'zod';

// When the bot may write (docs/bot-spec README): outside its hours it is silent, and waits for staff
// are counted in its hours only. Times are local to the process, which runs in the studio timezone
// (`ensureStudioTimezone` at boot), so `getDay` and `setHours` are studio days and hours.

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/** `Settings.botActiveHours`: windows per weekday (0 is Sunday). A day without a window is closed. */
export const botActiveHoursSchema = z.array(
  z.object({ day: z.number().int().min(0).max(6), start: hhmm, end: hhmm }).refine((w) => w.start < w.end, { message: 'start after end' }),
);
export type BotActiveHours = z.infer<typeof botActiveHoursSchema>;

export interface BotSchedule {
  mode: 'always_on' | 'custom_hours';
  hours: BotActiveHours;
}

const at = (day: Date, hm: string) => {
  const d = new Date(day);
  const [h, m] = hm.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
};

/** The window that contains `t` or the next one after it, looking a week ahead. */
function windowFrom(t: Date, hours: BotActiveHours): { start: Date; end: Date } | null {
  for (let offset = 0; offset <= 7; offset++) {
    const day = new Date(t);
    day.setDate(day.getDate() + offset);
    const windows = hours
      .filter((w) => w.day === day.getDay())
      .map((w) => ({ start: at(day, w.start), end: at(day, w.end) }))
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    const w = windows.find((x) => x.end > t);
    if (w) return w;
  }
  return null;
}

/** The first moment at or after `t` when the bot may write. With no windows at all, any time. */
export function nextBotTime(t: Date, schedule: BotSchedule): Date {
  if (schedule.mode === 'always_on') return t;
  const w = windowFrom(t, schedule.hours);
  if (!w) return t;
  return w.start > t ? w.start : t;
}

/** `minutes` of bot hours after `from`: a two-hour wait that starts at 17:00 in a 10:00-18:00 day ends at 11:00 the next. */
export function addBotMinutes(from: Date, minutes: number, schedule: BotSchedule): Date {
  if (schedule.mode === 'always_on') return new Date(from.getTime() + minutes * 60_000);
  let cursor = nextBotTime(from, schedule);
  let left = minutes * 60_000;
  for (let i = 0; i < 1000; i++) {
    const w = windowFrom(cursor, schedule.hours);
    if (!w) return new Date(cursor.getTime() + left);
    const available = w.end.getTime() - cursor.getTime();
    if (left <= available) return new Date(cursor.getTime() + left);
    left -= available;
    cursor = nextBotTime(w.end, schedule);
  }
  return cursor;
}

export function botSchedule(settings: { botScheduleMode: 'always_on' | 'custom_hours'; botActiveHours: unknown }): BotSchedule {
  return {
    mode: settings.botScheduleMode,
    hours: settings.botActiveHours === null ? [] : botActiveHoursSchema.parse(settings.botActiveHours),
  };
}
