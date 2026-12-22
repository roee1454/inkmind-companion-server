import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { SimulationRuns } from '../../../domain/costs/simulation-runs/simulation-runs.service.js';
import { isSimulatedPhone } from '../../../domain/whatsapp/simulated-phone.rules.js';
import { InboundMessageService } from '../inbound-message.service.js';
import type { SimulatedMessageDto } from './simulation.dto.js';

const POLL_MS = 1000;
/** After the bot has spoken: a turn can send more than one message, so wait this long for a late one. */
const SETTLE_MS = 2500;
/** A message that starts no turn (staff has the conversation, the bot is off) ends the wait after this. */
const NO_TURN_MS = 4000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Plays a customer: files a WhatsApp message as Meta's webhook would, then waits for the bot's turn to finish. */
@Injectable()
export class SimulationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly inbound: InboundMessageService,
    private readonly runs: SimulationRuns,
  ) {}

  async send(input: SimulatedMessageDto) {
    const phone = this.phoneOf(input.phone);
    await this.runs.requireOpen();
    const started = new Date();
    const wamid = `sim.in.${randomUUID()}`;
    await this.inbound.process({
      kind: 'message',
      phoneNumberId: null,
      wamid,
      from: phone.slice(1),
      userId: null,
      timestamp: String(Math.floor(started.getTime() / 1000)),
      senderName: input.name ?? null,
      message: {
        type: input.image ? 'image' : 'text',
        body: input.text,
        media: input.image
          ? {
              mediaId: `sim.media.${randomUUID()}`,
              mimeType: 'image/png',
              filename: null,
            }
          : null,
        location: null,
        replyToWamid: null,
        platformKind: null,
        forwarded: false,
      },
    });

    const timedOut = await this.waitForBot(phone, started, input.waitSeconds);
    return { wamid, timedOut, ...(await this.readSince(phone, started)), run: await this.runs.latest() };
  }

  /** The whole conversation of a simulated customer, with what the bot did to the calendar. */
  async transcript(rawPhone: string) {
    const phone = this.phoneOf(rawPhone);
    const customer = await this.prisma.customer.findUnique({
      where: { phone },
    });
    if (!customer) throw domainError('customer_not_found');
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: customer.id },
      include: { messages: { orderBy: { timestamp: 'asc' } } },
    });
    const appointments = await this.prisma.appointment.findMany({
      where: { customerId: customer.id },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        kind: true,
        status: true,
        startTime: true,
        durationMinutes: true,
        tattooDescription: true,
        notes: true,
        priceMin: true,
        priceMax: true,
        cancelledBy: true,
      },
    });
    return {
      customer: { id: customer.id, name: customer.name, phone },
      conversation: conversation && {
        id: conversation.id,
        status: conversation.status,
        control: conversation.control,
        staffCallReason: conversation.staffCallReason,
        botTurnPhase: conversation.botTurnPhase,
      },
      messages: (conversation?.messages ?? []).map(toMessage),
      appointments,
    };
  }

  private phoneOf(raw: string): string {
    if (!isSimulatedPhone(raw))
      throw domainError(
        'invalid_phone',
        'המספר חייב להיות מספר סימולציה: +999 ואחריו 6 עד 10 ספרות.',
      );
    const trimmed = raw.trim();
    return trimmed.startsWith('+') ? trimmed : `+${trimmed}`;
  }

  /** Polls until the bot's turn is over; true when `seconds` ran out first. */
  private async waitForBot(
    phone: string,
    since: Date,
    seconds: number,
  ): Promise<boolean> {
    const deadline = Date.now() + seconds * 1000;
    let spokeAt: number | null = null;
    const begun = Date.now();
    while (Date.now() < deadline) {
      await sleep(POLL_MS);
      // The run ended while the bot worked: no answer is coming.
      if ((await this.runs.latest())?.state !== 'open') return false;
      const { conversation, replies } = await this.readSince(phone, since);
      if (!conversation) continue;
      const idle = conversation.botTurnPhase === null;
      if (replies.length > 0) spokeAt ??= Date.now();
      if (idle && spokeAt && Date.now() - spokeAt >= SETTLE_MS) return false;
      if (idle && !spokeAt && Date.now() - begun >= NO_TURN_MS) {
        if (conversation.status !== 'bot_active') return false;
      }
    }
    return true;
  }

  private async readSince(phone: string, since: Date) {
    const customer = await this.prisma.customer.findUnique({
      where: { phone },
    });
    const conversation = customer
      ? await this.prisma.conversation.findUnique({
          where: { customerId: customer.id },
        })
      : null;
    const replies = conversation
      ? (
          await this.prisma.message.findMany({
            where: {
              conversationId: conversation.id,
              direction: 'outbound',
              timestamp: { gt: since },
            },
            orderBy: { timestamp: 'asc' },
          })
        ).map(toMessage)
      : [];
    return {
      replies,
      conversation: conversation && {
        id: conversation.id,
        status: conversation.status,
        control: conversation.control,
        staffCallReason: conversation.staffCallReason,
        botTurnPhase: conversation.botTurnPhase,
      },
    };
  }
}

function toMessage(m: {
  direction: string;
  senderType: string;
  type: string;
  body: string | null;
  timestamp: Date;
  errorDetail: string | null;
}) {
  return {
    from: m.direction === 'inbound' ? 'customer' : m.senderType,
    type: m.type,
    body: m.body,
    at: m.timestamp.toISOString(),
    ...(m.errorDetail ? { error: m.errorDetail } : {}),
  };
}
