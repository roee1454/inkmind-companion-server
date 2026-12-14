import { Injectable, Logger } from '@nestjs/common';
import { generateText } from 'ai';
import { bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { botTextsSchema } from '../../../domain/settings/settings.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { parseWorkHours } from '../../../domain/staff/staff.rules.js';
import { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { depositFor } from '../booking-engine.rules.js';
import type { TurnResult } from '../turn/turn.service.js';
import { GUARD_FALLBACK, guardPhrasing } from './guard.rules.js';
import { buildPhraserInput, formatWorkHours, PHRASER_SYSTEM_PROMPT } from './phrasing.rules.js';
import { planReply, type ReplyInput } from './reply.rules.js';

const PHRASER_TIMEOUT_MS = 10_000;
const MISSING_LABEL = { description: 'תיאור', placement: 'מיקום בגוף', size: 'גודל משוער' } as const;

export interface ComposedReply {
  /** The message to the customer, or null when the turn has nothing to say. */
  text: string | null;
  /** The model's text broke the output guard (X7) or the model failed: the conversation goes to staff. */
  needsStaff: boolean;
}

/** Turns what a customer turn did into the bot's message: studio texts as written, the rest phrased and guarded. */
@Injectable()
export class ResponderService {
  private readonly logger = new Logger(ResponderService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly models: ModelProvider,
  ) {}

  async compose(turn: TurnResult, customerName: string | null): Promise<ComposedReply> {
    const settings = await this.settings.get();
    const parts = planReply({
      decision: turn.decision,
      steps: turn.steps,
      slot: turn.slot,
      question: turn.question,
      faqAnswer: turn.faqAnswer,
      customerQuestion: turn.reading?.question ?? null,
      texts: botTextsSchema.parse(settings.botTexts),
      request: await this.requestFacts(turn, settings),
    });
    if (!parts.length) return { text: null, needsStaff: false };

    const fixed = parts.flatMap((p) => (p.kind === 'fixed' ? [p.text] : []));
    const says = parts.filter((p) => p.kind === 'say');
    if (!says.length) return { text: fixed.join('\n\n'), needsStaff: false };

    const phrased = await this.phrase(buildPhraserInput(parts, customerName));
    const facts = says.flatMap((p) => p.facts).concat(customerName ? [customerName] : []);
    const verdict = phrased === null ? null : guardPhrasing(phrased, facts);
    if (!verdict?.ok) {
      if (verdict) this.logger.warn(`phrasing blocked (${verdict.reason}: ${verdict.found})`);
      return { text: GUARD_FALLBACK, needsStaff: true };
    }
    return { text: [phrased, ...fixed].join('\n\n'), needsStaff: false };
  }

  private async phrase(prompt: string): Promise<string | null> {
    try {
      const { text } = await generateText({
        model: this.models.phraser(),
        system: PHRASER_SYSTEM_PROMPT,
        prompt,
        abortSignal: AbortSignal.timeout(PHRASER_TIMEOUT_MS),
      });
      return text.trim() || null;
    } catch (error) {
      this.logger.warn(`phraser failed: ${String(error)}`);
      return null;
    }
  }

  /** The request the turn was about, as the facts a reply may state. */
  private async requestFacts(turn: TurnResult, settings: Awaited<ReturnType<SettingsService['get']>>): Promise<ReplyInput['request']> {
    const id =
      turn.steps.find((s) => s.entity === 'booking_requests')?.id ??
      (turn.question?.target?.entity === 'booking_request' ? turn.question.target.id : null) ??
      ('id' in turn.decision && turn.decision.do !== 'appointment_event' ? turn.decision.id : null);
    if (!id) return null;
    const r = await this.prisma.bookingRequest.findUnique({ where: { id }, include: { staff: { select: { name: true, workHours: true } } } });
    if (!r) return null;
    const details = bookingRequestDetailsSchema.parse(r.details ?? {});
    return {
      kind: r.kind,
      artistName: r.staff?.name ?? null,
      proposedStart: r.proposedStart,
      // A form may still be needed; the amount is what the customer is told either way.
      deposit: r.kind ? (depositFor(r.kind, settings, false)?.amount ?? null) : null,
      missing: (['description', 'placement', 'size'] as const).filter((k) => details[k] === undefined).map((k) => MISSING_LABEL[k]),
      artistHours: r.staff ? formatWorkHours(parseWorkHours(r.staff.workHours)) : null,
    };
  }
}
