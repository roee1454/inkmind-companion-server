import { Injectable } from '@nestjs/common';
import { type Tool, tool } from 'ai';
import { z } from 'zod';
import { fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import { SlotService } from '../slots/slot.service.js';
import { modelSlotProblem, WEEKDAYS_EN } from './model-date.rules.js';
import { readSlotWords } from '../slots/slot.rules.js';

/** Days of a stretch whose free times are looked up; the engine offers from the whole stretch later. */
const LOOKED_AT_DAYS = 14;

/** Whose calendar the days are looked up in. */
export interface DateScope {
  artists: { id: string; name: string }[];
  /** The artist of the open request, when one was chosen. */
  staffId: string | null;
  durationMinutes: number;
  requestId?: string | undefined;
  customerId: string;
  saidAt: Date;
  /** The customer's message, and whether a day is already being talked about (BC-162). */
  said?: string;
  dayOnTable?: boolean;
}

const inputSchema = z.object({
  slot: z.string().describe('The value you are about to give as slotText'),
  weekday: z.enum(WEEKDAYS_EN).nullable().describe('The weekday the customer named, or null'),
  dayOfMonth: z.number().int().nullable().describe('The day of the month the customer named, or null'),
  artist: z.string().nullable().describe('The artist the message names, or null'),
});

const named = (ymd: string) => `${ymd} ${WEEKDAYS_EN[fromYmd(ymd).getDay()]}`;

/** BC-095: what the interpreter checks its days with. Reads the calendar and changes nothing. */
@Injectable()
export class DateCheckService {
  constructor(private readonly slots: SlotService) {}

  tool(scope: DateScope): Tool<z.infer<typeof inputSchema>> {
    return tool({
      description: "Check the day and hour you worked out against the studio's calendar, before giving slotText.",
      inputSchema,
      execute: (input) => this.check(scope, input),
    });
  }

  async check(scope: DateScope, { slot, weekday, dayOfMonth, artist }: z.infer<typeof inputSchema>) {
    const problem = modelSlotProblem(slot, { weekday, dayOfMonth, ...(scope.said !== undefined && { said: scope.said }), dayOnTable: scope.dayOnTable ?? false }, scope.saidAt);
    if (problem) return { ok: false as const, problem };
    const words = readSlotWords(slot);
    const all =
      words.kind === 'exact' ? [toYmd(words.start)]
      : words.kind === 'day' ? [words.date]
      : words.kind === 'range' || words.kind === 'choices' ? words.dates
      : [];
    // "Earliest", or an hour with no day: there is no day to look up.
    if (!all.length) return { ok: true as const, days: [], freeDays: [], freeTimes: null, timeFree: null, whyNot: null };
    const dates = all.slice(0, LOOKED_AT_DAYS);
    const chosen = scope.artists.find((a) => a.name === artist)?.id ?? scope.staffId;
    const staffIds = chosen ? [chosen] : scope.artists.map((a) => a.id);
    const starts = await this.slots.freeOnDaysAmong(staffIds, {
      dates,
      durationMinutes: scope.durationMinutes,
      customerId: scope.customerId,
      now: scope.saidAt,
      ...(scope.requestId && { requestId: scope.requestId }),
    });
    const freeDays = [...new Set(starts.map(toYmd))].map(named);
    const oneDay = all.length === 1;
    const time = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return {
      ok: true as const,
      days: dates.map(named),
      freeDays,
      freeTimes: oneDay ? starts.map(time) : null,
      timeFree: words.kind === 'exact' ? starts.some((s) => s.getTime() === words.start.getTime()) : null,
      whyNot: oneDay && !freeDays.length ? (await this.slots.whyNoneOn(staffIds, dates[0]!, scope.saidAt)).reason : null,
    };
  }
}
