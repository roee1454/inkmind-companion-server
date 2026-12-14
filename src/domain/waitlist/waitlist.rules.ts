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

/** The window of an entry with no appointment: the weekday of the slot the customer asked for, two hours either side. */
export function windowAround(start: Date): WaitlistWindow {
  const h = start.getHours();
  return {
    days: [start.getDay()],
    from: `${pad(Math.max(0, h - WINDOW_SPREAD_HOURS))}:${pad(start.getMinutes())}`,
    to: `${pad(Math.min(23, h + WINDOW_SPREAD_HOURS))}:${pad(start.getMinutes())}`,
  };
}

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
 * appointment takes only its wanted slot, with the same artist; one without takes a start in its window.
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
  if (!w.success) return null;
  const m = slot.start.getHours() * 60 + slot.start.getMinutes();
  return w.data.days.includes(slot.start.getDay()) && m >= minutesOf(w.data.from) && m <= minutesOf(w.data.to) ? slot.start : null;
}

/** The customer's place in line: entries still waiting for the same artist (or any) that joined before, plus one (W1, W2). */
export function placeInLine(entry: { createdAt: Date; preferredStaffId: string | null }, active: { createdAt: Date; preferredStaffId: string | null }[]): number {
  const ahead = active.filter(
    (o) => o.createdAt < entry.createdAt && (!entry.preferredStaffId || !o.preferredStaffId || o.preferredStaffId === entry.preferredStaffId),
  );
  return ahead.length + 1;
}

/** The start offered to an entry now: its wanted slot when it has an appointment, else the freed slot. */
export function offeredAt(e: { currentAppointmentId: string | null; wantedStart: Date | null; offeredSlots: Date[] }): Date | null {
  return e.currentAppointmentId ? e.wantedStart : (e.offeredSlots.at(-1) ?? null);
}
