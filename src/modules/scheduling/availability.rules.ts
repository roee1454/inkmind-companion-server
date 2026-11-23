import { minutesToTime, timeToMinutes } from '../../common/time/date-utils.js';
import type { AvailableDaySlots } from './availability.types.js';

/** Local-time slot range (the studio zone is the process zone). */
export function slotToRange(
  date: string,
  timeSlot: string,
  durationHours: number,
) {
  const [year = 2026, month = 1, day = 1] = date.split('-').map(Number);
  const [hour = 0, minute = 0] = timeSlot.split(':').map(Number);
  const start = new Date(year, month - 1, day, hour, minute);
  const end = new Date(start.getTime() + durationHours * 60 * 60 * 1000);
  return { start, end };
}

/**
 * Past-date gate: the model resolves relative dates ("ראשון הבא") itself, and a miss-by-a-week lands on
 * a date that already passed. Without this gate that slot reads as available and gets booked silently.
 */
export function slotIsInPast(date: string, timeSlot: string): boolean {
  return slotToRange(date, timeSlot, 0).start.getTime() <= Date.now();
}

/**
 * Up to three slots spread over the day's span instead of the first three in the morning: the
 * spacing adapts so a long free day offers morning, afternoon and evening.
 */
export function recommendSlots(
  daySlots: string[],
  durationMins: number,
): string[] {
  const first = timeToMinutes(daySlots[0] ?? '00:00');
  const last = timeToMinutes(daySlots[daySlots.length - 1] ?? '00:00');
  const span = last - first;
  const minSpacing =
    span >= 180
      ? Math.max(durationMins, Math.floor(span / 3))
      : Math.max(60, durationMins);

  const picked: string[] = [];
  for (const slot of daySlots) {
    const slotMins = timeToMinutes(slot);
    const tooClose = picked.some(
      (p) => Math.abs(slotMins - timeToMinutes(p)) < minSpacing,
    );
    if (!tooClose) picked.push(slot);
    if (picked.length >= 3) break;
  }
  if (picked.length < 3 && daySlots.length > picked.length) {
    for (const slot of daySlots) {
      if (!picked.includes(slot)) {
        picked.push(slot);
        if (picked.length >= 3) break;
      }
    }
    picked.sort();
  }
  return picked.length > 0 ? picked : daySlots.slice(0, 3);
}

/** One line about a day for the model: whole day free, or the recommended hours out of how many are free. */
export function daySummary(input: {
  dayName: string;
  date: string;
  isEntireDayFree: boolean;
  workWindow: { start: number; end: number };
  recommended: string[];
  freeCount: number;
}): string {
  const [, month = '01', day = '01'] = input.date.split('-');
  const label = `${input.dayName} (${day}.${month})`;
  return input.isEntireDayFree
    ? `${label}: פנוי כל היום מ-${minutesToTime(input.workWindow.start)} עד ${minutesToTime(input.workWindow.end)}`
    : `${label}: ${input.recommended.join(' או ')} (מתוך ${input.freeCount} משבצות פנויות)`;
}

/** The sentence the bot can say as is: the first three days with free time. */
export function readyProposal(
  artistName: string,
  durationHours: number,
  days: AvailableDaySlots[],
): string {
  if (days.length === 0)
    return `לא נמצאו תורים פנויים של ${durationHours} שעות בטווח התאריכים שנבדק.`;
  const parts = days.slice(0, 3).map((ad) => {
    const [, m = '01', d = '01'] = ad.date.split('-');
    if (ad.isEntireDayFree && ad.workingHoursRange) {
      const [start = '10:00', end = '18:00'] = ad.workingHoursRange.split('-');
      return `ב${ad.dayOfWeek} (${d}.${m}) פנוי כל היום מ-${start} עד ${end}`;
    }
    return `ב${ad.dayOfWeek} (${d}.${m}) ב-${ad.recommendedSlots.join(' או ב-')}`;
  });
  return `${artistName} פנוי: ${parts.join(', ')}. איזו שעה נוחה לך?`;
}
