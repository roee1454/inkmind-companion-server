import { Injectable } from '@nestjs/common';
import { type Tool, tool } from 'ai';
import { z } from 'zod';
import { addDays, fromYmd, toYmd } from '../../../platform/common/time/date-utils.js';
import { SlotService } from '../slots/slot.service.js';
import { modelDateProblem } from './model-date.rules.js';

/** Days of a stretch whose free times are looked up; the engine offers from the whole stretch later. */
const LOOKED_AT_DAYS = 14;
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Whose calendar the days are looked up in. */
export interface DateScope {
  artists: { id: string; name: string }[];
  /** The artist of the open request, when one was chosen. */
  staffId: string | null;
  durationMinutes: number;
  requestId?: string | undefined;
  customerId: string;
  saidAt: Date;
}

const inputSchema = z.object({
  from: z.string().describe('First day, YYYY-MM-DD'),
  to: z.string().describe('Last day, YYYY-MM-DD; the same as from for one day'),
  words: z.string().describe("The customer's day words, as in slotText"),
  artist: z.string().nullable().describe('The artist the message names, or null'),
});

const named = (ymd: string) => `${ymd} ${WEEKDAYS_EN[fromYmd(ymd).getDay()]}`;

/** BC-095: what the interpreter checks its days with. Reads the calendar and changes nothing. */
@Injectable()
export class DateCheckService {
  constructor(private readonly slots: SlotService) {}

  tool(scope: DateScope): Tool<z.infer<typeof inputSchema>> {
    return tool({
      description: "Check the days you worked out for the customer's words against the studio's calendar, before giving slotFrom and slotTo.",
      inputSchema,
      execute: (input) => this.check(scope, input),
    });
  }

  async check(scope: DateScope, { from, to, words, artist }: z.infer<typeof inputSchema>) {
    const problem = modelDateProblem(words, from, to, scope.saidAt);
    if (problem) return { ok: false as const, problem };
    const chosen = scope.artists.find((a) => a.name === artist)?.id ?? scope.staffId;
    const staffIds = chosen ? [chosen] : scope.artists.map((a) => a.id);
    const dates: string[] = [];
    for (let day = fromYmd(from); toYmd(day) <= to && dates.length < LOOKED_AT_DAYS; day = addDays(day, 1)) dates.push(toYmd(day));
    const starts = await this.slots.freeOnDaysAmong(staffIds, {
      dates,
      durationMinutes: scope.durationMinutes,
      customerId: scope.customerId,
      now: scope.saidAt,
      ...(scope.requestId && { requestId: scope.requestId }),
    });
    const freeDays = [...new Set(starts.map(toYmd))].map(named);
    const whyNot = from === to && !freeDays.length ? (await this.slots.whyNoneOn(staffIds, from, scope.saidAt)).reason : null;
    return { ok: true as const, from: named(from), to: named(to), freeDays, lookedUpTo: named(dates.at(-1)!), whyNot };
  }
}
