import { windowOpen } from '../../conversations/whatsapp-window.rules.js';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { ConversationState } from '../../../generated/prisma/enums.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';
import {
  attentionLabel,
  conversationStateLabel,
} from '../../conversations/staff-attention.rules.js';
import { readTool, type AssistantToolSet } from '../assistant-tool.js';

/** Reading WhatsApp conversations: what was said, who is waiting, and whether the 24 h window is open. */
@Injectable()
export class ConversationReadAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set();

  constructor(private readonly prisma: PrismaService) {}

  build() {
    return {
      get_customer_conversation: readTool(
        'קורא את היסטוריית השיחה המלאה בוואטסאפ עם הלקוח/ה: הודעות אחרונות, כיוון (לקוח/בוט/נציג), תמונות רפרנס שנשלחו, שלב נוכחי, ומצב חלון 24 השעות.',
        z.object({
          customerId: z.string().optional().describe('מזהה הלקוח/ה'),
          conversationId: z
            .string()
            .optional()
            .describe('מזהה השיחה (אופציונלי אם סופק customerId)'),
          limit: z
            .number()
            .int()
            .min(1)
            .max(50)
            .default(20)
            .optional()
            .describe('כמות הודעות אחרונות לקריאה (ברירת מחדל: 20)'),
        }),
        async ({ customerId, conversationId, limit = 20 }) => {
          const where: Prisma.ConversationWhereInput | null = conversationId
            ? { id: conversationId }
            : customerId
              ? { customerId }
              : null;
          const conversation = where
            ? await this.prisma.conversation.findFirst({
                where,
                include: { customer: true, activeProject: true },
              })
            : null;
          if (!conversation)
            return {
              status: 'error',
              message: 'לא נמצאה שיחה עבור הלקוח/ה או המזהה המבוקש.',
            };

          const [recent, unreadCount] = await Promise.all([
            this.prisma.message.findMany({
              where: { conversationId: conversation.id },
              orderBy: { timestamp: 'desc' },
              take: Math.min(Math.max(limit, 1), 50),
            }),
            this.prisma.message.count({
              where: {
                conversationId: conversation.id,
                direction: 'inbound',
                seen: false,
              },
            }),
          ]);
          return {
            status: 'success',
            message: `נקראו ${recent.length} הודעות מהשיחה.`,
            data: {
              conversationId: conversation.id,
              customerId: conversation.customerId,
              customerName: conversation.customer.name || null,
              customerPhone: conversation.customer.phone,
              status: conversation.status,
              state: conversation.state,
              stateLabel: conversationStateLabel(conversation.state),
              attentionReason: attentionLabel(conversation),
              activeProject: conversation.activeProject
                ? {
                    id: conversation.activeProject.id,
                    title: conversation.activeProject.title,
                    stage: conversation.activeProject.stage,
                  }
                : null,
              isWindowOpen: windowOpen(conversation),
              windowExpiresAt:
                conversation.whatsappWindowExpiresAt?.toISOString() ?? null,
              unreadCount,
              messages: recent.reverse().map((m) => ({
                id: m.id,
                senderType: m.senderType,
                direction: m.direction,
                type: m.type,
                body: m.body || '',
                mediaCategory: m.mediaCategory || null,
                timestamp: m.timestamp.toISOString(),
              })),
            },
          };
        },
      ),

      list_conversations: readTool(
        'מציג רשימת שיחות וואטסאפ פעילות או שיחות שממתינות למענה נציג, עם תצוגה מקדימה של ההודעה האחרונה ושלב הטיפול.',
        z.object({
          status: z
            .enum([
              'bot_active',
              'escalated',
              'staff_handling',
              'closed',
              'all',
            ])
            .default('all')
            .optional(),
          state: z
            .enum(ConversationState)
            .optional()
            .describe(
              'סינון לפי שלב בבוט (למשל AWAIT_PRICE_OFFER, AWAIT_PAYMENT)',
            ),
          needsAttentionOnly: z
            .boolean()
            .default(false)
            .optional()
            .describe('להציג רק שיחות שממתינות למענה אנושי'),
          limit: z.number().int().min(1).max(50).default(15).optional(),
        }),
        async ({
          status = 'all',
          state,
          needsAttentionOnly = false,
          limit = 15,
        }) => {
          const rows = await this.prisma.conversation.findMany({
            where: { status: status === 'all' ? undefined : status, state },
            include: { customer: true, activeProject: true },
            orderBy: { lastMessageAt: { sort: 'desc', nulls: 'last' } },
            take: Math.min(Math.max(limit * 2, 20), 50),
          });
          const unread = new Map(
            (
              await this.prisma.message.groupBy({
                by: ['conversationId'],
                where: {
                  conversationId: { in: rows.map((c) => c.id) },
                  direction: 'inbound',
                  seen: false,
                },
                _count: { _all: true },
              })
            ).map((u) => [u.conversationId, u._count._all]),
          );
          let items = rows.map((c) => {
            const attention = attentionLabel(c);
            return {
              conversationId: c.id,
              customerId: c.customerId,
              customerName: c.customer.name || 'ללא שם',
              customerPhone: c.customer.phone,
              status: c.status,
              state: c.state,
              stateLabel: conversationStateLabel(c.state),
              attentionReason: attention,
              needsAttention: Boolean(
                attention ||
                c.status === 'staff_handling' ||
                (unread.get(c.id) ?? 0) > 0,
              ),
              projectTitle: c.activeProject?.title || null,
              lastMessagePreview: c.lastMessagePreview || '',
              lastMessageAt: (c.lastMessageAt ?? c.updatedAt).toISOString(),
            };
          });
          if (needsAttentionOnly) items = items.filter((i) => i.needsAttention);
          const finalItems = items.slice(0, limit);
          return {
            status: 'success',
            message: `נמצאו ${finalItems.length} שיחות.`,
            data: finalItems,
          };
        },
      ),

      search_conversation_messages: readTool(
        'מחפש הודעות טקסט בתוך שיחות וואטסאפ לפי מילת חיפוש חופשית (למשל: סקיצה, מחיר, צמיד).',
        z.object({
          query: z
            .string()
            .min(2)
            .max(100)
            .describe('מילת חיפוש בתוכן ההודעות'),
          customerId: z
            .string()
            .optional()
            .describe('אופציונלי: להגביל חיפוש ללקוח/ה ספציפי/ת'),
          limit: z.number().int().min(1).max(30).default(10).optional(),
        }),
        async ({ query, customerId, limit = 10 }) => {
          const conversation = customerId
            ? await this.prisma.conversation.findUnique({
                where: { customerId },
              })
            : null;
          if (customerId && !conversation)
            return {
              status: 'error',
              message: 'לא נמצאה שיחה עבור הלקוח/ה הזה/ו.',
            };
          const rows = await this.prisma.message.findMany({
            where: {
              conversationId: conversation?.id,
              body: { contains: query, mode: 'insensitive' },
            },
            include: { conversation: { include: { customer: true } } },
            orderBy: { timestamp: 'desc' },
            take: limit,
          });
          return {
            status: 'success',
            message: `נמצאו ${rows.length} הודעות תואמות.`,
            data: rows.map((m) => ({
              messageId: m.id,
              conversationId: m.conversationId,
              customerId: m.conversation.customerId,
              customerName: m.conversation.customer.name || 'לקוח ללא שם',
              senderType: m.senderType,
              direction: m.direction,
              body: m.body,
              timestamp: m.timestamp.toISOString(),
            })),
          };
        },
      ),
    };
  }

  commit(toolName: string): Promise<string> {
    return Promise.reject(
      new Error(`Unknown conversation action: ${toolName}`),
    );
  }
}
