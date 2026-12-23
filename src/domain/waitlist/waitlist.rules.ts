import { z } from 'zod';

// docs/bot-spec/05-waitlist.md: who a freed slot is offered to, and the customer's place in line.

const hhmm = z.string().regex(/^\d{2}:\d{2}$/u);

/** The days (0 Sunday to 6) and hours an entry without an appointment waits for. */
export const waitlistWindowSchema = z.object({ days: z.array(z.number().int().min(0).max(6)).min(1), from: hhmm, to: hhmm });
export type WaitlistWindow = z.infer<typeof waitlistWindowSchema>;

/** Hours around the asked time that an entry without an appointment also takes. */
const WINDOW_SPREAD_HOURS = 2;

const pad = (n: number) => String(n).padStart(2, '0');
const minutesOf = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

/**
 * The window of an entry with no appointment: the weekday of the slot the customer asked for, and the hours they
 * said ("בערב", "אחרי חמש") when they said some (B-70), else two hours either side of the asked time.
 */
export function windowAround(start: Date, hours?: { from: number; to: number }): WaitlistWindow {
  if (hours) return { days: [start.getDay()], from: `${pad(hours.from)}:00`, to: `${pad(Math.min(23, hours.to))}:${hours.to >= 24 ? '59' : '00'}` };
  const h = start.getHours();
  return {
    days: [start.getDay()],
    from: `${pad(Math.max(0, h - WINDOW_SPREAD_HOURS))}:${pad(start.getMinutes())}`,
    to: `${pad(Math.min(23, h + WINDOW_SPREAD_HOURS))}:${pad(start.getMinutes())}`,
  };
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export interface WaitlistCandidate {
  id: string;
  customerId: string;
  preferredStaffId: string | null;
  /** The appointment the customer holds and would move, with its artist and length. */
  current: { staffId: string | null; durationMinutes: number | null } | null;
  wantedStart: Date | null;
  window: unknown;
  offeredSlots: Date[];
}

export interface FreedSlot {
  staffId: string;
  start: Date;
  durationMinutes: number;
  /** The customer whose appointment freed it: never offered their own slot back. */
  customerId: string;
}

/**
 * Where this entry would be offered inside the freed slot, or null when it does not fit: an entry with an
 * appointment takes only its wanted slot, with the same artist; one without takes a start in its window, on the day it asked for.
 * A slot is offered to an entry once at most (W7). Times are read in the studio timezone.
 */
export function offerStart(e: WaitlistCandidate, slot: FreedSlot, now: Date): Date | null {
  if (e.customerId === slot.customerId) return null;
  if (e.offeredSlots.some((s) => s.getTime() === slot.start.getTime())) return null;
  const tomorrow = new Date(now);
  tomorrow.setHours(0, 0, 0, 0);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (slot.start < tomorrow) return null;
  if (e.preferredStaffId && e.preferredStaffId !== slot.staffId) return null;
  const slotEnd = slot.start.getTime() + slot.durationMinutes * 60_000;
  if (e.current) {
    if (!e.wantedStart || e.current.staffId !== slot.staffId) return null;
    const wantedEnd = e.wantedStart.getTime() + (e.current.durationMinutes ?? slot.durationMinutes) * 60_000;
    return e.wantedStart >= slot.start && wantedEnd <= slotEnd ? e.wantedStart : null;
  }
  const w = waitlistWindowSchema.safeParse(e.window);
  if (!w.success || (e.wantedStart && !sameDay(e.wantedStart, slot.start))) return null;
  const m = slot.start.getHours() * 60 + slot.start.getMinutes();
  return w.data.days.includes(slot.start.getDay()) && m >= minutesOf(w.data.from) && m <= minutesOf(w.data.to) ? slot.start : null;
}

export interface LineEntry {
  createdAt: Date;
  preferredStaffId: string | null;
  wantedStart: Date | null;
  window: unknown;
}

/** What an entry waits for, as minutes of the week ([day, from, to]) for a window, or an exact stretch of time. */
function wants(e: LineEntry): { days: number[]; from: number; to: number } | { at: Date } | null {
  const w = waitlistWindowSchema.safeParse(e.window);
  if (w.success) return { days: w.data.days, from: minutesOf(w.data.from), to: minutesOf(w.data.to) };
  return e.wantedStart ? { at: e.wantedStart } : null;
}

/** Whether two entries could be offered the same freed slot. An entry with nothing to compare waits for anything. */
function competes(a: LineEntry, b: LineEntry): boolean {
  const x = wants(a);
  const y = wants(b);
  if (!x || !y) return true;
  if (a.wantedStart && b.wantedStart && !sameDay(a.wantedStart, b.wantedStart)) return false;
  const spread = WINDOW_SPREAD_HOURS * 60;
  const ofDay = (d: Date) => d.getHours() * 60 + d.getMinutes();
  if ('at' in x && 'at' in y) return Math.abs(x.at.getTime() - y.at.getTime()) < spread * 60_000;
  if ('at' in x || 'at' in y) {
    const [at, w] = 'at' in x ? [x.at, y as { days: number[]; from: number; to: number }] : [(y as { at: Date }).at, x];
    return w.days.includes(at.getDay()) && ofDay(at) >= w.from && ofDay(at) <= w.to;
  }
  return x.days.some((d) => y.days.includes(d)) && x.from <= y.to && y.from <= x.to;
}

/**
 * The customer's place in line (W1, W2): entries ahead that wait for the same artist (or any) and for a time that
 * overlaps this one's (B-71), plus one. Someone waiting for Tuesday morning is not ahead of a Friday evening wait.
 */
export function placeInLine(entry: LineEntry, active: LineEntry[]): number {
  const ahead = active.filter(
    (o) =>
      o.createdAt < entry.createdAt &&
      (!entry.preferredStaffId || !o.preferredStaffId || o.preferredStaffId === entry.preferredStaffId) &&
      competes(entry, o),
  );
  return ahead.length + 1;
}

/** The start offered to an entry now: its wanted slot when it has an appointment, else the freed slot. */
export function offeredAt(e: { currentAppointmentId: string | null; wantedStart: Date | null; offeredSlots: Date[] }): Date | null {
  return e.currentAppointmentId ? e.wantedStart : (e.offeredSlots.at(-1) ?? null);
}
