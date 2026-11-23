import { STUDIO_TIMEZONE } from './timezone.js';
import { addDays, toYmd, weekdayName } from './date-utils.js';

/**
 * Today and the two Sunday-to-Saturday weeks around it in the studio's day, as the facts both
 * prompts (customer bot, staff assistant) hand the model so it never computes a weekday itself.
 */
export function studioWeekReference(now: Date = new Date()): {
  today: string;
  weekday: string;
  thisWeek: { from: string; to: string };
  nextWeek: { from: string; to: string };
} {
  const today = new Date(
    now.toLocaleString('en-US', { timeZone: STUDIO_TIMEZONE }),
  );
  const weekStart = addDays(today, -today.getDay());
  const nextWeekStart = addDays(weekStart, 7);
  return {
    today: toYmd(today),
    weekday: weekdayName(today.getDay()),
    thisWeek: { from: toYmd(weekStart), to: toYmd(addDays(weekStart, 6)) },
    nextWeek: {
      from: toYmd(nextWeekStart),
      to: toYmd(addDays(nextWeekStart, 6)),
    },
  };
}
