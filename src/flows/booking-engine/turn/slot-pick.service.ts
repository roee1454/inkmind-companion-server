import { Injectable } from '@nestjs/common';
import { bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import type { BotQuestion } from '../../../domain/conversations/bot-question/bot-question.rules.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { addDays, fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import { EARLIEST, earliestOptions, hasPartOfDay, inWeekOf, nextDays, preferPartOfDay, readSlotWords, withSameHour } from '../slots/slot.rules.js';
import { type SlotCheck, SlotService } from '../slots/slot.service.js';
import { saysSameDay } from '../../../domain/booking-requests/datetime/time-extraction.rules.js';
import { WaitlistTurns } from '../waitlist/turns.service.js';
import { dayLabel, slotMinutes } from './request.rules.js';
import type { TurnDecision, TurnResult } from './turn.rules.js';

/** At most this many starts of a named day are offered. */
const MAX_DAY_OPTIONS = 6;
/** How many days after a full day are looked in for the nearest free ones (B-38). */
const AFTER_FULL_DAYS = 14;

export type SlotNote = NonNullable<TurnResult['slotNote']>;

/** What a saved day offers when a move outside the customer's turn asks for a slot (B4). */
export interface SavedOffer {
  offered?: Date[];
  lost?: { check: SlotCheck; wanted: Date };
  slotNote: SlotNote | null;
  /** A fact for the reply: the words the customer said the day in. */
  asked: string;
}

/** A slot checked against the calendar; with any artist (R10), the artist free at that time. */
export type CheckedSlot = { start: Date; check: SlotCheck; staffId?: string };

/** What the slot reading needs of the turn, and what it fills in: the slots offered and a note on what was said. */
export interface SlotCtx {
  customerId: string;
  artists: { id: string }[];
  now: Date;
  /** When the customer wrote it: what day "מחר" is (B-18). */
  saidAt: Date;
  /** The question open before the turn: slots it offered on one day make that the day talked about. */
  question: BotQuestion | null;
  offered: Date[];
  slotNote: SlotNote | null;
  /** A request with no artist yet is read against every artist (a calendar question before the artist is chosen, BC-085). */
  anyArtist?: boolean;
}

/** The slot a decision names, read from the customer's words and checked against the calendar, outside the transaction. */
@Injectable()
export class SlotPick {
  constructor(
    private readonly prisma: PrismaService,
    private readonly slots: SlotService,
    private readonly waitlistTurns: WaitlistTurns,
  ) {}

  /** The time on the request is the one staff offered on the approval card (G4). */
  private async staffProposed(id: string): Promise<boolean> {
    const last = await this.prisma.stateTransition.findFirst({ where: { entity: 'booking_requests', entityId: id, outcome: 'APPLIED' }, orderBy: { createdAt: 'desc' }, select: { event: true } });
    return last?.event === 'staff_proposed_slot';
  }

  /**
   * The offer stands on the calendar of the moment it was made. Read again when the customer answers: the
   * options that are no longer free are dropped, and `wantedFree` says the time they first asked for, which
   * was taken, is free now (an event removed from the calendar, an appointment cancelled).
   */
  async refreshOffer(q: BotQuestion, requestId: string | null, ctx: { artists: { id: string }[]; customerId: string; now: Date }): Promise<{ options: BotQuestion['options']; wantedFree: boolean }> {
    if (q.kind !== 'choose_slot' || !requestId) return { options: q.options, wantedFree: false };
    const request = await this.prisma.bookingRequest.findUnique({ where: { id: requestId } });
    const staffIds = request?.staffId ? [request.staffId] : request?.anyArtist ? ctx.artists.map((a) => a.id) : [];
    if (!request || !staffIds.length) return { options: q.options, wantedFree: false };
    const base = { durationMinutes: slotMinutes(request.estimate), requestId, customerId: ctx.customerId, now: ctx.now };
    const isFree = async (start: Date) => (await this.slots.checkAmong(staffIds, { ...base, start })).check === 'ok';
    const options: BotQuestion['options'] = [];
    for (const o of q.options) if (await isFree(new Date(o.value))) options.push(o);
    const wantedFree = q.wanted ? await isFree(new Date(q.wanted)) : false;
    return { options, wantedFree };
  }

  /**
   * B4: a day the customer said before the request asked for a slot, read when a move outside their turn asks for
   * it (the artist's estimate, "needs a consultation"). Nothing is proposed: the free times of that day are offered,
   * or the time asked for is said as taken with its alternatives.
   */
  async savedOffer(requestId: string, ctx: { artists: { id: string }[]; customerId: string; now: Date }): Promise<SavedOffer | null> {
    const row = await this.prisma.bookingRequest.findUnique({ where: { id: requestId }, select: { details: true } });
    const { slotText, slotSaidAt } = bookingRequestDetailsSchema.parse(row?.details ?? {});
    if (!slotText) return null;
    const slotCtx: SlotCtx = { ...ctx, saidAt: slotSaidAt ? new Date(slotSaidAt) : ctx.now, question: null, offered: [], slotNote: null };
    const slot = await this.beforeRun({ do: 'check_slot', id: requestId, text: slotText, start: null }, requestId, slotCtx);
    const asked = `הלקוח ביקש קודם: "${slotText}"`;
    if (slot?.check.check === 'ok') return { offered: [slot.start], slotNote: null, asked };
    if (slot) return { lost: { check: slot.check, wanted: slot.start }, slotNote: null, asked };
    if (!slotCtx.offered.length) return null;
    return { offered: slotCtx.offered, slotNote: slotCtx.slotNote, asked };
  }

  async beforeRun(decision: TurnDecision, openRequestId: string | null, ctx: SlotCtx): Promise<CheckedSlot | null> {
    if (decision.do === 'waitlist_event' && decision.event === 'accepted') return this.waitlistTurns.checkOffer(decision.id, ctx.customerId, ctx.now);
    const id = decision.do === 'check_slot' || decision.do === 'request_event' ? decision.id : openRequestId;
    if (!id) return null;
    const request = await this.prisma.bookingRequest.findUnique({ where: { id } });
    // R10: no artist chosen: every active artist, and the slot takes the first one free.
    const staffIds = request?.staffId ? [request.staffId] : request?.anyArtist || ctx.anyArtist ? ctx.artists.map((a) => a.id) : [];
    if (!request || !staffIds.length) return null;
    const base = { durationMinutes: slotMinutes(request.estimate), requestId: id, customerId: ctx.customerId, now: ctx.now };
    const check = async (start: Date, staffChosen = false) => {
      const { staffId, ...c } = await this.slots.checkAmong(staffIds, { ...base, start, staffChosen });
      return { start, check: c, ...(staffId && !request.staffId ? { staffId } : {}) };
    };

    if (decision.do === 'request_event' && decision.event === 'slot_confirmed' && request.proposedStart) return check(request.proposedStart, await this.staffProposed(id));

    const said = decision.do === 'check_slot' ? decision.text : decision.do === 'request_event' ? (decision.slotText ?? null) : null;
    const reference = said ? await this.reference(request) : null;
    const text = said ? withSameHour(said, reference) : null;
    const start = decision.do === 'check_slot' && decision.start ? new Date(decision.start) : null;
    if (start) return check(start);
    if (!text) return null;
    const earliest = async (dates: string[]) => earliestOptions(await this.slots.freeOnDaysAmong(staffIds, { ...base, dates }));
    if (EARLIEST.test(text)) {
      ctx.offered = await earliest(nextDays(ctx.now));
      ctx.slotNote = ctx.offered.length ? null : { kind: 'day_full', day: null };
      return null;
    }
    const anchor = saysSameDay(text) ? reference : (offeredDay(ctx.question) ?? reference);
    const words = inWeekOf(readSlotWords(text, ctx.saidAt, anchor), text, reference, ctx.now);
    switch (words.kind) {
      case 'exact':
        return check(words.start);
      case 'range': {
        const free = await this.slots.freeOnDaysAmong(staffIds, { ...base, dates: words.dates });
        // "שבוע הבא בערב": the evenings first; with none free that week, the other hours are offered and the customer is told.
        const inPart = free.filter((s) => hasPartOfDay([s], words.timeOfDay, words.fromHour));
        ctx.offered = earliestOptions(inPart.length ? inPart : free);
        if (!ctx.offered.length) ctx.slotNote = { kind: 'day_full', day: null };
        else if (!inPart.length) ctx.slotNote = { kind: 'part_full', day: `${dayLabel(words.dates[0]!)} עד ${dayLabel(words.dates.at(-1)!)}` };
        return null;
      }
      case 'day':
      case 'choices': {
        const dates = words.kind === 'day' ? [words.date] : words.dates;
        const free = await this.slots.freeOnDaysAmong(staffIds, { ...base, dates });
        const part = words.kind === 'day' ? words.timeOfDay : undefined;
        const fromHour = words.kind === 'day' ? words.fromHour : undefined;
        ctx.offered = preferPartOfDay(free, part, fromHour).slice(0, MAX_DAY_OPTIONS).sort((a, b) => a.getTime() - b.getTime());
        // "שישי בערב" with only the morning free says so, never swaps the evening for the morning quietly (B-38).
        if (ctx.offered.length && !hasPartOfDay(free, part, fromHour) && words.kind === 'day') ctx.slotNote = { kind: 'part_full', day: dayLabel(words.date) };
        if (ctx.offered.length) return null;
        // Nothing that day: why, and the nearest free days after it (B-38, B-39, B-40).
        const why = await this.slots.whyNoneOn(staffIds, dates[0]!, ctx.now);
        const from = why.reason === 'past' || why.reason === 'same_day' ? toYmd(ctx.now) : dates.at(-1)!;
        const after = Array.from({ length: AFTER_FULL_DAYS }, (_, i) => toYmd(addDays(fromYmd(from), i + 1)));
        ctx.offered = why.reason === 'beyond_horizon' ? await earliest(lastDays(why.lastDay)) : await earliest(after);
        ctx.slotNote = { kind: 'day_full', day: words.kind === 'day' ? dayLabel(words.date) : dates.map(dayLabel).join(', '), why: why.reason, lastDay: dayLabel(why.lastDay), note: why.note };
        return null;
      }
      case 'hour_only':
        ctx.slotNote = { kind: 'which_day' };
        return null;
      case 'no_such_date':
        ctx.slotNote = { kind: 'unclear', said: words.said };
        return null;
      default:
        ctx.slotNote = { kind: 'unclear' };
        return null;
    }
  }

  /** The time the request's slot is talked about from: its proposed slot, else the appointment it moves (B2). */
  async reference(request: { proposedStart: Date | null; replacesAppointmentId: string | null }): Promise<Date | null> {
    const moved = request.proposedStart || !request.replacesAppointmentId ? null : await this.prisma.appointment.findUnique({ where: { id: request.replacesAppointmentId } });
    return request.proposedStart ?? moved?.startTime ?? null;
  }
}

/** The day of the slots the open question offered, when they are all on one day. */
function offeredDay(q: BotQuestion | null): Date | null {
  if (q?.kind !== 'choose_slot' || !q.options.length) return null;
  const days = new Set(q.options.map((o) => toYmd(new Date(o.value))));
  return days.size === 1 ? new Date(q.options[0]!.value) : null;
}

/** The last week up to the horizon's last day, for a customer who asked further ahead. */
function lastDays(lastDay: string): string[] {
  const end = fromYmd(lastDay);
  return Array.from({ length: 7 }, (_, i) => toYmd(addDays(end, i - 6)));
}
