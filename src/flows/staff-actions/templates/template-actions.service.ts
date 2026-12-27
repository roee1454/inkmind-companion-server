import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { toCanonicalE164Phone } from '../../../platform/common/phone/phone.js';
import type { Message } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import {
  WhatsAppApiError,
  type TemplateComponent,
} from '../../../integrations/whatsapp/whatsapp.client.js';
import { CustomerIntakeService } from '../../../domain/customers/intake/intake.service.js';
import { ConversationsService } from '../../../domain/conversations/conversations.service.js';
import { WhatsAppGateway } from '../../../domain/whatsapp/whatsapp.gateway.service.js';
import type {
  SendTemplateDto,
  StartWithTemplateDto,
  StartWithTemplateResultDto,
  TemplatesDto,
} from '../conversation/actions.dto.js';
import {
  CustomerMessenger,
  type ConversationWithCustomer,
} from '../../../domain/whatsapp/customer-messenger.service.js';
import { ENGINE_TEMPLATE_NAMES, TEMPLATE_CATALOG } from '../../../domain/whatsapp/templates/catalog.rules.js';
import { TemplateWordings } from '../../../domain/whatsapp/templates/wordings.service.js';
import { sendableTemplates } from './templates.rules.js';

const variablesSchema = z.array(z.string());

/** WhatsApp message templates: list, send, and open a conversation with one. */
@Injectable()
export class TemplateActionsService {
  private readonly logger = new Logger(TemplateActionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly conversations: ConversationsService,
    private readonly intake: CustomerIntakeService,
    private readonly wordings: TemplateWordings,
  ) {}

  async listTemplates(): Promise<TemplatesDto> {
    if (!this.gateway.isConfigured()) return this.answer([]);
    try {
      const approved = await this.gateway.client().getApprovedTemplates();
      const wordings = (await this.wordings.all()).map((w) => ({ ...w, variables: variablesSchema.parse(w.variables) }));
      return this.answer(sendableTemplates(approved, wordings));
    } catch (error) {
      this.logger.warn(`failed to fetch templates from Meta: ${String(error)}`);
      return this.answer([]);
    }
  }

  /**
   * `templates` are what staff may send now (one text per template and language). `catalog` is every template the bot
   * sends, once, with its name, step and the languages it is approved in, so a screen can show one that is still missing.
   */
  private answer(templates: TemplatesDto['templates']): TemplatesDto {
    return {
      templates,
      hasApprovedTemplates: templates.length > 0,
      catalog: ENGINE_TEMPLATE_NAMES.map((name) => {
        const info = TEMPLATE_CATALOG[name]!;
        return {
          name,
          displayName: info.label,
          description: info.description,
          step: info.step,
          approvedLanguages: templates
            .filter(
              (t) => t.key === name && t.status.toUpperCase() === 'APPROVED',
            )
            .map((t) => t.language),
        };
      }),
    };
  }

  async sendTemplate(
    conversationId: string,
    staff: AuthUser,
    dto: SendTemplateDto,
  ) {
    const conversation = await this.messenger.load(conversationId);
    return this.executeSendTemplate(conversation, staff, dto);
  }

  /** Opens a conversation with a customer (existing or new, by phone) through an approved template. */
  async startWithTemplate(
    staff: AuthUser,
    dto: StartWithTemplateDto,
  ): Promise<StartWithTemplateResultDto> {
    let customer = null as Awaited<
      ReturnType<typeof this.prisma.customer.findUnique>
    >;
    if (dto.customerId) {
      customer = await this.prisma.customer.findUnique({
        where: { id: dto.customerId },
      });
      // A customer picked in the app that no longer exists means its list is stale: never fall through to the
      // phone lookup, which would recreate a customer that was deliberately deleted.
      if (!customer)
        throw domainError(
          'customer_not_found',
          'הלקוח/ה שנבחר/ה כבר לא קיים/ת במערכת. רשימת הלקוחות רועננה, נא לבחור שוב.',
        );
    }
    if (!customer) {
      if (!dto.phone) throw domainError('customer_or_phone_required');
      const phone = toCanonicalE164Phone(dto.phone);
      if (!phone || phone.length < 8) throw domainError('invalid_phone');
      customer = await this.intake.findOrCreateByPhone(
        phone,
        dto.customerName?.trim(),
      );
    }
    if (!customer.phone)
      throw domainError(
        'conversation_without_phone',
        'ללקוח/ה אין מספר טלפון תקין לשליחת וואטסאפ.',
      );

    const now = new Date();
    const existing = await this.conversations.findByCustomer(customer.id);
    const conversation = existing
      ? await this.conversations.setStatusAndTouch(
          existing.id,
          dto.initialStatus,
          now,
        )
      : await this.conversations.startForCustomer({
          customerId: customer.id,
          reason: 'template_started_conversation',
          now,
          status: dto.initialStatus,
          actor: 'staff',
        });
    const message = await this.executeSendTemplate(
      { ...conversation, customer },
      staff,
      dto,
    );
    return { conversationId: conversation.id, message };
  }

  private async executeSendTemplate(
    conversation: ConversationWithCustomer,
    staff: AuthUser,
    dto: SendTemplateDto,
  ) {
    const to = this.messenger.phoneOf(conversation);
    const client = this.gateway.client();
    // A template asked for by its catalog name goes out in the studio's own wording when one is in use (BC-101).
    const send = await this.wordings.resolve(dto.templateName, dto.languageCode, dto.parameters);
    const components: TemplateComponent[] | undefined =
      send.params.length > 0
        ? [
            {
              type: 'body',
              parameters: send.params.map((text) => ({
                type: 'text' as const,
                text,
              })),
            },
          ]
        : undefined;
    let wamid: string;
    try {
      ({ wamid } = await client.sendTemplate({
        to,
        templateName: send.name,
        languageCode: dto.languageCode,
        components,
      }));
    } catch (error) {
      const detail =
        error instanceof WhatsAppApiError ? error.message : String(error);
      throw domainError(
        'whatsapp_send_failed',
        `שליחת תבנית וואטסאפ נכשלה: ${detail}`,
      );
    }
    const body =
      send.body ||
      dto.renderedBody?.trim() ||
      `[תבנית: ${dto.templateName}] ${dto.parameters.join(' | ')}`.trim();
    const message: Message = await this.messenger.store(
      conversation.id,
      wamid,
      body,
      'template',
      {
        senderType: 'staff',
        senderStaffId: staff.id,
      },
    );
    return this.conversations.toMessageDto(message);
  }
}
