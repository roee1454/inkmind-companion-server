import { Injectable, Logger } from '@nestjs/common';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import {
  toCanonicalE164Phone,
  formatPhoneForDisplay,
} from '../../platform/common/phone/phone.js';
import type { Message } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { recordTransition } from '../../platform/history/history.js';
import {
  WhatsAppApiError,
  type TemplateComponent,
} from '../../integrations/whatsapp/whatsapp.client.js';
import { ConversationsService } from '../../domain/conversations/conversations.service.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';
import type {
  SendTemplateDto,
  StartWithTemplateDto,
  StartWithTemplateResultDto,
  TemplatesDto,
} from './conversation-actions.dto.js';
import {
  CustomerMessenger,
  type ConversationWithCustomer,
} from '../../domain/whatsapp/customer-messenger.service.js';
import {
  KNOWN_TEMPLATE_METADATA,
  parseTemplateParameters,
  shouldExcludeTemplate,
} from './templates.rules.js';

/** WhatsApp message templates: list, send, and open a conversation with one. */
@Injectable()
export class TemplateActionsService {
  private readonly logger = new Logger(TemplateActionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly messenger: CustomerMessenger,
    private readonly conversations: ConversationsService,
  ) {}

  async listTemplates(): Promise<TemplatesDto> {
    if (!this.gateway.isConfigured())
      return { templates: [], hasApprovedTemplates: false };
    try {
      const templates = (await this.gateway.client().getApprovedTemplates())
        .filter(
          (tpl) =>
            !shouldExcludeTemplate({ name: tpl.name, language: tpl.language }),
        )
        .map((tpl) => {
          const body = tpl.components?.find((c) => c.type === 'BODY');
          const bodyText = body?.text || '';
          const known = KNOWN_TEMPLATE_METADATA[tpl.name];
          return {
            id: tpl.id || tpl.name,
            name: tpl.name,
            displayName: known?.label || tpl.name.replace(/_/g, ' '),
            description:
              known?.description || `תבנית מאושרת Meta (${tpl.category})`,
            language: tpl.language,
            category: tpl.category,
            status: tpl.status,
            bodyText,
            params: parseTemplateParameters(
              tpl.name,
              bodyText,
              body?.example?.body_text?.[0],
            ),
          };
        });
      return { templates, hasApprovedTemplates: templates.length > 0 };
    } catch (error) {
      this.logger.warn(`failed to fetch templates from Meta: ${String(error)}`);
      return { templates: [], hasApprovedTemplates: false };
    }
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
          404,
          'customer_not_found',
          'הלקוח/ה שנבחר/ה כבר לא קיים/ת במערכת. רשימת הלקוחות רועננה, נא לבחור שוב.',
        );
    }
    if (!customer) {
      if (!dto.phone)
        throw domainError(
          400,
          'customer_or_phone_required',
          'יש לבחור לקוח/ה או להזין מספר טלפון.',
        );
      const phone = toCanonicalE164Phone(dto.phone);
      if (!phone || phone.length < 8)
        throw domainError(400, 'invalid_phone', 'מספר טלפון לא תקין.');
      customer = await this.prisma.customer.findUnique({ where: { phone } });
      const name = dto.customerName?.trim();
      if (!customer) {
        customer = await this.prisma.customer.create({
          data: { phone, name: name || formatPhoneForDisplay(phone) },
        });
      } else if (
        name &&
        (!customer.name ||
          customer.name === formatPhoneForDisplay(phone) ||
          customer.name === phone)
      ) {
        customer = await this.prisma.customer.update({
          where: { id: customer.id },
          data: { name },
        });
      }
    }
    if (!customer.phone)
      throw domainError(
        409,
        'conversation_without_phone',
        'ללקוח/ה אין מספר טלפון תקין לשליחת וואטסאפ.',
      );

    const now = new Date();
    let conversation = await this.prisma.conversation.findUnique({
      where: { customerId: customer.id },
    });
    if (!conversation) {
      conversation = await this.prisma.$transaction(async (tx) => {
        const created = await tx.conversation.create({
          data: {
            customerId: customer.id,
            status: dto.initialStatus,
            state: 'COLLECTING_INFO',
            lastMessageAt: now,
          },
        });
        await recordTransition(tx, {
          entity: 'conversations',
          entityId: created.id,
          from: null,
          to: 'COLLECTING_INFO',
          actor: 'staff',
          reason: 'template_started_conversation',
        });
        return created;
      });
    } else {
      conversation = await this.prisma.conversation.update({
        where: { id: conversation.id },
        data: { status: dto.initialStatus, lastMessageAt: now },
      });
    }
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
    const components: TemplateComponent[] | undefined =
      dto.parameters.length > 0
        ? [
            {
              type: 'body',
              parameters: dto.parameters.map((text) => ({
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
        templateName: dto.templateName,
        languageCode: dto.languageCode,
        components,
      }));
    } catch (error) {
      const detail =
        error instanceof WhatsAppApiError ? error.message : String(error);
      throw domainError(
        502,
        'whatsapp_send_failed',
        `שליחת תבנית וואטסאפ נכשלה: ${detail}`,
      );
    }
    const body =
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
