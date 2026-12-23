import { Injectable } from '@nestjs/common';
import { studioBase } from '../prompts/base.rules.js';
import { CatchUpService } from './catch-up.service.js';
import { agreedTo, type CaughtUp, withCatchUp } from './catch-up.rules.js';
import { type DateScope, DateCheckService } from './date-check.service.js';
import { type ContextInput, interpreterContext, nowLabel, requestLines } from './context.rules.js';
import type { ChatLine, Interpretation } from './interpretation.rules.js';
import { withModelDate } from './model-date.rules.js';
import { InterpreterService } from './interpreter.service.js';

export interface TurnReading {
  /** Null when the message was read without the model (a bare answer, files only). */
  reading: Interpretation | null;
  /** BC-084: what the stretch staff held settled, when staff wrote since the bot's last turn. */
  caught: CaughtUp | null;
  /** BC-084: the reading's time is the one staff offered and the customer said yes to. */
  agreedSlot: boolean;
}

/**
 * Reads a customer turn: the interpreter on the new message and, when staff wrote since the bot's last turn, the
 * catch-up on that stretch of the conversation, side by side; what the catch-up kept fills what the message left out.
 */
@Injectable()
export class TurnReader {
  constructor(
    private readonly interpreter: InterpreterService,
    private readonly catchUp: CatchUpService,
    private readonly dates: DateCheckService,
  ) {}

  async read(text: string, ctx: ContextInput, opts: { skip: boolean; sinceStaff?: readonly ChatLine[]; dates?: Omit<DateScope, 'saidAt'> }): Promise<TurnReading> {
    if (opts.skip) return { reading: null, caught: null, agreedSlot: false };
    const [read, caught] = await Promise.all([
      this.interpreter.interpret(text, interpreterContext(ctx), opts.dates && { check_dates: this.dates.tool({ ...opts.dates, saidAt: ctx.now }) }),
      opts.sinceStaff?.length ? this.catchUp.read(opts.sinceStaff, requestLines(ctx.request), ctx.now, nowLabel(ctx.now), studioBase(ctx.now, ctx.language)) : null,
    ]);
    // BC-094: a day only the model could read; the catch-up's own words, when it gave them, are left as they are.
    const dated = withModelDate(read, ctx.now);
    const reading = caught ? withCatchUp(dated, caught, ctx.now) : dated;
    return { reading, caught, agreedSlot: agreedTo(caught, reading.slotText, ctx.now) };
  }
}
