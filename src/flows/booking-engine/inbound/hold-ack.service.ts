import { Injectable } from '@nestjs/common';
import { STAFF_NOTE_PREFIX } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';
import { botSchedule, nextBotTime } from '../../../domain/settings/bot/bot-hours.rules.js';
import { botTextsSchema } from '../../../domain/settings/settings.rules.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { holdAckDue } from './inbound.rules.js';

/** BC-088: tells a customer who writes while their conversation waits for staff that staff have it. */
@Injectable()
export class StaffHoldAck {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly messenger: CustomerMessenger,
  ) {}

  /** Sends the fixed line when it is due (`holdAckDue`); true when it was sent. */
  async customerWrote(conversationId: string, now = new Date()): Promise<boolean> {
    const [settings, conversation] = await Promise.all([this.settings.get(), this.messenger.load(conversationId)]);
    const handed = await this.prisma.stateTransition.findFirst({
      where: { entity: 'conversations', entityId: conversationId, to: 'staff', outcome: 'APPLIED' },
      orderBy: { createdAt: 'desc' },
      select: { event: true, createdAt: true },
    });
    const ack = botTextsSchema.parse(settings.botTexts).staffHoldAck;
    const since = handed?.createdAt ?? now;
    const [staffWrote, lastAck] = await Promise.all([
      this.prisma.message.count({ where: { conversationId, direction: 'outbound', senderType: 'staff', createdAt: { gte: since }, NOT: { whatsappMessageId: { startsWith: STAFF_NOTE_PREFIX } } } }),
      this.prisma.message.findFirst({ where: { conversationId, direction: 'outbound', senderType: 'ai_bot', body: ack, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);
    const due = holdAckDue({
      control: conversation.control,
      level: conversation.botLevelOverride ?? settings.botLevel,
      inBotHours: nextBotTime(now, botSchedule(settings)) <= now,
      handedBy: handed?.event ?? null,
      staffWroteSince: staffWrote > 0,
      lastAckAt: lastAck?.createdAt ?? null,
      now,
    });
    if (!due) return false;
    await this.messenger.sendText(conversation, ack, { senderType: 'ai_bot' });
    return true;
  }
}
