import { Injectable } from '@nestjs/common';
import { studioBase, studioContext } from '../prompts/base.rules.js';
import { calendarLines } from './model-date.rules.js';
import { CatchUpService } from './catch-up.service.js';
import { agreedTo, type CaughtUp, pickUpReading, withCatchUp } from './catch-up.rules.js';
import { type DateScope, DateCheckService } from './date-check.service.js';
import { type ContextInput, interpreterContext, nowLabel, requestLines } from './context.rules.js';
import type { ChatLine, Interpretation } from './interpretation.rules.js';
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
 * `pickUp`: given back with no new message (BC-180), so there is only the stretch to read.
 */
@Injectable()
export class TurnReader {
  constructor(
    private readonly interpreter: InterpreterService,
    private readonly catchUp: CatchUpService,
    private readonly dates: DateCheckService,
  ) {}

  async read(text: string, ctx: ContextInput, opts: { skip: boolean; pickUp?: boolean; sinceStaff?: readonly ChatLine[]; dates?: Omit<DateScope, 'saidAt' | 'said' | 'dayOnTable'> }): Promise<TurnReading> {
    if (opts.skip && !opts.pickUp) return { reading: null, caught: null, agreedSlot: false };
    const dayOnTable = Boolean(ctx.request?.proposedStart) || ctx.question?.kind === 'choose_slot';
    const [read, caught] = await Promise.all([
      opts.pickUp ? null : this.interpreter.interpret(text, interpreterContext(ctx), opts.dates && { check_dates: this.dates.tool({ ...opts.dates, saidAt: ctx.now, said: text, dayOnTable }) }),
      opts.sinceStaff?.length ? this.catchUp.read(opts.sinceStaff, requestLines(ctx.request), nowLabel(ctx.now), { context: studioContext(ctx.studioContext), base: studioBase(ctx.now, ctx.language) }, calendarLines(ctx.now)) : null,
    ]);
    const reading = !caught ? read : read ? withCatchUp(read, caught, !ctx.focus) : pickUpReading(caught);
    return { reading, caught, agreedSlot: agreedTo(caught, reading?.slotText) };
  }
}
