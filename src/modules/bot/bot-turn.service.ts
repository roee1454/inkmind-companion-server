import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { BotTurnRunner } from '../conversation-turns/bot-turn-runner.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { conversationLink } from '../notifications/notifications.rules.js';

/**
 * INTERIM (replaced by the AI engine in P4c, `runBotTurnInner`): until the engine is ported a turn hands
 * the conversation to staff with a visible reason instead of leaving the customer unanswered.
 */
@Injectable()
export class BotTurnService extends BotTurnRunner {
  private readonly logger = new Logger(BotTurnService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {
    super();
  }

  async run(conversationId: string): Promise<void> {
    this.logger.warn(`bot engine not ported yet; escalating ${conversationId}`);
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        status: 'escalated',
        isStaffCalled: true,
        staffCallReason: 'system_model_error',
      },
    });
    await this.notifications.create({
      title: 'הבוט עדיין לא פעיל בשרת החדש',
      message: 'השיחה הועברה לצוות כדי שלקוח לא יישאר בלי מענה.',
      type: 'error',
      link: conversationLink(conversationId),
    });
  }

  abort(): void {
    // Nothing runs yet, so there is nothing to stop.
  }
}
