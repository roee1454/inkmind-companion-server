import { Injectable, Logger } from '@nestjs/common';
import { domainError } from '../../common/errors/domain-error.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../appointments/active-appointment.service.js';
import { BotTurnControl } from '../bot/bot-turn-control.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { CustomerMessaging } from '../customer-messaging/customer-messaging.service.js';
import { HealthDeclarationCompletion } from '../health-declaration/health-declaration-completion.service.js';
import { HEALTH_FORM_MISSING_FOR_STAFF } from '../settings/studio-copy.js';
import { SettingsService } from '../settings/settings.service.js';
import { healthLinkReminderMessage } from './customer-messages.rules.js';

/** Staff actions on the health declaration step. */
@Injectable()
export class HealthDeclarationActionsService {
  private readonly logger = new Logger(HealthDeclarationActionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly messaging: CustomerMessaging,
    private readonly conversations: ConversationsService,
    private readonly completion: HealthDeclarationCompletion,
    private readonly turns: BotTurnControl,
    private readonly active: ActiveAppointmentService,
    private readonly settings: SettingsService,
  ) {}

  /** Staff confirmed the customer's health declaration: a free sketch is booked, anything else goes on to the deposit. */
  async confirmHealthDeclaration(conversationId: string): Promise<void> {
    const conversation = await this.conversations.withCustomer(conversationId);
    await this.prisma.customer.update({
      where: { id: conversation.customerId },
      data: {
        healthDeclarationSigned: true,
        healthDeclarationDate: new Date(),
      },
    });
    const appointment = await this.active.forBot(conversation.customerId);
    await this.completion.complete({
      conversation,
      appointment,
      source: 'staff',
      customerName: conversation.customer.name ?? '',
    });
  }

  /** Sends the health declaration link again. */
  async resendHealthDeclarationLink(conversationId: string): Promise<void> {
    this.turns.cancel(conversationId);
    await this.conversations.withCustomer(conversationId);
    const formUrl =
      (await this.settings.get()).healthDeclarationFormUrl?.trim() || '';
    if (!formUrl) {
      throw domainError(
        409,
        'health_declaration_url_missing',
        HEALTH_FORM_MISSING_FOR_STAFF,
      );
    }
    await this.messaging
      .send(
        { conversationId },
        { type: 'text', body: healthLinkReminderMessage(formUrl) },
        { senderType: 'ai_bot' },
      )
      .catch((error) =>
        this.logger.warn(
          `failed to resend the health declaration link: ${String(error)}`,
        ),
      );
  }
}
