import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { isSimulatedPhone } from '../../../domain/whatsapp/simulated-phone.rules.js';
import { attribution } from '../../../platform/history/attribution.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import { ConversationStateService } from '../../../domain/conversations/state/state.service.js';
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
    private readonly active: ActiveAppointmentService,
    private readonly writer: AppointmentWriter,
    private readonly machine: ConversationStateService,
  ) {}

  async send(input: SimulatedMessageDto) {
    const phone = this.phoneOf(input.phone);
    const started = new Date();
    const wamid = `sim.in.${randomUUID()}`;
    await this.inbound.process({
      kind: 'message',
      wamid,
      from: phone.slice(1),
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
      },
    });

    const timedOut = await this.waitForBot(phone, started, input.waitSeconds);
    return { wamid, timedOut, ...(await this.readSince(phone, started)) };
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
        state: conversation.state,
        staffCallReason: conversation.staffCallReason,
        botTurnPhase: conversation.botTurnPhase,
      },
      messages: (conversation?.messages ?? []).map(toMessage),
      appointments,
    };
  }

  /** What staff's "confirm booking" button does to the customer's active appointment, so confirmed-booking chats can be tested. */
  async confirmAppointment(rawPhone: string) {
    const phone = this.phoneOf(rawPhone);
    const customer = await this.prisma.customer.findUnique({
      where: { phone },
    });
    if (!customer) throw domainError('customer_not_found');
    const conversation = await this.prisma.conversation.findUnique({
      where: { customerId: customer.id },
    });
    if (!conversation) throw domainError('conversation_not_found');
    const appointment = await this.active.forBot(customer.id);
    if (!appointment)
      throw domainError('no_active_appointment', 'לא נמצא תור פעיל ללקוח.');
    await this.prisma.$transaction((tx) =>
      this.writer.update(
        tx,
        appointment.id,
        { status: 'confirmed' },
        attribution('staff', 'manual_final_booking_confirm'),
      ),
    );
    await this.writer.announceChanged(appointment.id);
    await this.machine.transition(conversation.id, 'AWAITING_APPOINTMENT', {
      actor: 'staff',
      reason: 'manualFinalBookingConfirm',
      extra: {
        status: 'bot_active',
        isStaffCalled: false,
        staffCallReason: null,
      },
    });
    return this.transcript(phone);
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
        state: conversation.state,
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
