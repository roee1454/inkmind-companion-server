import { Injectable } from '@nestjs/common';
import { AppointmentAvailabilityService } from '../../../domain/appointments/availability/availability.service.js';
import { type BookingRequestDetails, bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import type { Interpretation } from '../interpret/interpretation.rules.js';
import { slotMinutes } from '../turn/request.rules.js';
import { SlotPick, type SlotCtx } from '../turn/slot-pick.service.js';
import type { TurnDecision } from '../turn/turn.rules.js';
import { bareHour, freeWindows, onDay, type Probe, quietHoldUntil } from './probe.rules.js';
import { EARLIEST, readSlotWords } from './slot.rules.js';
import { SlotService } from './slot.service.js';

/** The request has not reached choosing a slot: a calendar question is answered by the probe, not by the slot stage. */
const BEFORE_SLOT = new Set(['choosing_kind', 'choosing_artist', 'collecting_details', 'awaiting_estimate']);
/** At most this many days of free hours are listed. */
const MAX_HOURS_DAYS = 3;

type Artist = { id: string; name: string };
type Said = { text: string; saidAt: Date; fresh: boolean };

/**
 * BC-085 (Roee, 2026-12-20): a day or hour the customer asks about, or names, before the request reaches the slot
 * stage is checked against the calendar in the same turn, with the same reading as the slot stage. A free time is
 * kept quietly for them; the words are kept to be offered once the artist has estimated. Nothing is booked.
 */
@Injectable()
export class AvailabilityProbe {
  constructor(
    private readonly requests: BookingRequestsService,
    private readonly slots: SlotService,
    private readonly pick: SlotPick,
    private readonly availability: AppointmentAvailabilityService,
  ) {}

  async after(input: { customerId: string; reading: Interpretation | null; decision: TurnDecision; slotWork: boolean; artists: Artist[]; now: Date; saidAt: Date }): Promise<Probe | null> {
    const r = input.reading;
    if (!r || input.decision.do === 'handoff' || input.decision.do === 'external' || (!r.slotText && !r.availability)) return null;
    const request = await this.requests.openFor(input.customerId);
    // At the slot stage the slots offered answer it, except "which hours is he free": all of the day's free hours (decision 4).
    const slotStage = request?.state === 'choosing_slot' && r.availability === 'free_hours';
    if (!request || !(slotStage || (BEFORE_SLOT.has(request.state) && !input.slotWork))) return null;
    const said = this.words(r.slotText, bookingRequestDetailsSchema.parse(request.details ?? {}), input.saidAt);
    if (!said) return null;
    const staffIds = request.staffId ? [request.staffId] : input.artists.map((a) => a.id);
    if (!staffIds.length) return null;
    const nameOf = (id: string | null | undefined) => input.artists.find((a) => a.id === id)?.name ?? null;
    const minutes = slotMinutes(request.estimate);
    const base = { durationMinutes: minutes, requestId: request.id, customerId: input.customerId, now: input.now };

    let probe = r.availability === 'free_hours' ? await this.hours(said, staffIds, base) : null;
    if (slotStage) return probe && this.verified(probe, staffIds, minutes, nameOf);
    if (!probe) {
      const ctx: SlotCtx = { customerId: input.customerId, artists: input.artists, now: input.now, saidAt: said.saidAt, question: null, offered: [], slotNote: null, anyArtist: true };
      const slot = await this.pick.beforeRun({ do: 'check_slot', id: request.id, text: said.text, start: null }, request.id, ctx);
      const staffId = slot?.staffId ?? request.staffId;
      if (slot && slot.check.check === 'ok' && staffId) probe = { kind: 'free', start: slot.start, staffId, artist: nameOf(staffId) };
      else if (slot) probe = { kind: 'taken', start: slot.start, check: slot.check, artist: nameOf(request.staffId) };
      else probe = this.fromNote(said, ctx);
    }
    probe = await this.verified(probe, staffIds, minutes, nameOf);
    const hold = probe.kind === 'free' ? { start: probe.start, staffId: probe.staffId, until: quietHoldUntil(probe.start, input.now) } : null;
    await this.requests.rememberSlot(request.id, said.fresh ? { slotText: said.text, slotSaidAt: said.saidAt.toISOString() } : null, hold);
    return probe;
  }

  /**
   * The words to read: what this message said, or what was kept when it only asks ("which hours?"). An hour with no
   * day after a day was said ("ב־14" after "שלישי?") is that day at that hour.
   */
  private words(text: string | null, kept: BookingRequestDetails, saidAt: Date): Said | null {
    const keptAt = kept.slotSaidAt ? new Date(kept.slotSaidAt) : saidAt;
    if (!text) return kept.slotText ? { text: kept.slotText, saidAt: keptAt, fresh: false } : null;
    const bare = bareHour(text);
    if (kept.slotText && (bare || readSlotWords(text, saidAt).kind === 'hour_only')) {
      const day = readSlotWords(kept.slotText, keptAt);
      const anchor = day.kind === 'day' ? fromYmd(day.date) : day.kind === 'exact' ? day.start : null;
      const start = anchor && bare ? new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate(), bare.hours, bare.minutes) : null;
      const w = start ? { kind: 'exact' as const, start } : anchor ? readSlotWords(text, saidAt, anchor) : null;
      if (w?.kind === 'exact') return { text: onDay(w.start), saidAt, fresh: true };
    }
    return { text, saidAt, fresh: true };
  }

  /** "Which hours is he free on Tuesday?": every free stretch of the day, not three starts (Roee, decision 4). */
  private async hours(said: Said, staffIds: string[], base: { durationMinutes: number; requestId: string; customerId: string; now: Date }): Promise<Probe | null> {
    const w = readSlotWords(said.text, said.saidAt);
    const dates = w.kind === 'day' ? [w.date] : w.kind === 'choices' || w.kind === 'range' ? w.dates : w.kind === 'exact' ? [toYmd(w.start)] : [];
    const days: { date: string; windows: ReturnType<typeof freeWindows> }[] = [];
    for (const date of dates) {
      const free = await this.slots.freeOnDaysAmong(staffIds, { ...base, dates: [date] });
      if (free.length) days.push({ date, windows: freeWindows(free, base.durationMinutes) });
      if (days.length === MAX_HOURS_DAYS) break;
    }
    return days.length ? { kind: 'hours', days } : null;
  }

  /** No single time was checked: what the slot reading offered and noted, as an answer. */
  private fromNote(said: Said, ctx: SlotCtx): Probe {
    const note = ctx.slotNote;
    if (note?.kind === 'which_day') return { kind: 'which_day' };
    if (note?.kind === 'unclear') return { kind: 'unclear', ...(note.said ? { said: note.said } : {}) };
    const w = EARLIEST.test(said.text) ? null : readSlotWords(said.text, said.saidAt);
    if (w?.kind === 'day' && ctx.offered.length && note?.kind !== 'day_full') return { kind: 'day_open', date: w.date, partFull: note?.kind === 'part_full' };
    if (ctx.offered.length || note) return { kind: 'days', offered: ctx.offered, note: note ?? null };
    return { kind: 'unclear' };
  }

  /** An answer stands only where the artist's Google Calendar agrees with the studio's records (Roee, decision 5). */
  private async verified(probe: Probe, staffIds: string[], minutes: number, nameOf: (id: string) => string | null): Promise<Probe> {
    const days =
      probe.kind === 'free' ? [{ start: probe.start, minutes, staff: [probe.staffId] }]
      : probe.kind === 'day_open' ? [{ start: fromYmd(probe.date), minutes: 1440, staff: staffIds }]
      : probe.kind === 'hours' ? probe.days.map((d) => ({ start: fromYmd(d.date), minutes: 1440, staff: staffIds }))
      : probe.kind === 'days' ? [...new Set(probe.offered.map((o) => toYmd(o)))].map((d) => ({ start: fromYmd(d), minutes: 1440, staff: staffIds }))
      : [];
    for (const d of days)
      for (const staffId of d.staff) {
        const why = await this.availability.calendarDisagreement(staffId, d.start, d.minutes);
        if (why) return { kind: 'mismatch', start: probe.kind === 'free' ? probe.start : null, date: toYmd(d.start), artist: nameOf(staffId), why };
      }
    return probe;
  }
}
