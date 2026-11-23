import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { toYmd } from '../../../platform/common/time/date-utils.js';
import { minutesToTimeString } from '../../../platform/common/time/time-intervals.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { CustomerLifecycleService } from '../../../domain/customers/customer-lifecycle.service.js';
import { conversationStateLabel } from '../../../domain/conversations/staff-attention.rules.js';
import { PROJECT_STAGE_LABELS } from '../../../domain/projects/project-labels.rules.js';
import {
  readTool,
  writeTool,
  type AssistantToolContext,
  type AssistantToolSet,
} from '../assistant-tool.js';
import type { McpActionDiff } from '../assistant.types.js';
import { CUSTOMER_LIFECYCLE_LABELS, KIND_LABELS } from '../assistant-labels.js';

@Injectable()
export class CustomersAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set(['add_customer_note']);

  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycles: CustomerLifecycleService,
  ) {}

  build(ctx: AssistantToolContext) {
    return {
      get_customer: readTool(
        'מחזיר את פרטי הלקוח/ה המלאים (כולל פרויקטים, היסטוריית תורים אחרונה, ומצב שיחת הוואטסאפ) לפי מזהה לקוח.',
        z.object({ customerId: z.string() }),
        ({ customerId }) => this.getCustomer(customerId),
      ),

      add_customer_note: writeTool(
        ctx,
        'add_customer_note',
        'מציע להוסיף הערה לתיק הלקוח/ה (למשל מסיכום שיחת טלפון). לעולם לא שומר מיד — רק מציג הצעה לאישור הבעלים.',
        z.object({
          customerId: z.string(),
          note: z.string().min(1).max(1000),
        }),
        async ({ customerId, note }) => {
          const customer = await this.prisma.customer.findUniqueOrThrow({
            where: { id: customerId },
          });
          return {
            summary: `הוספת הערה — ${customer.name || customer.phone}`,
            rows: [{ label: 'הערה חדשה', before: '—', after: note }],
          } satisfies McpActionDiff;
        },
      ),
    };
  }

  /** The only place `add_customer_note` actually mutates. */
  async commit(
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    if (toolName !== 'add_customer_note')
      throw new Error(`Unknown customers action: ${toolName}`);
    const { customerId, note } = args as { customerId: string; note: string };
    const customer = await this.prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
    });
    const entry = `[${toYmd(new Date())}] ${note}`;
    await this.prisma.customer.update({
      where: { id: customerId },
      data: { notes: customer.notes ? `${entry}\n\n${customer.notes}` : entry },
    });
    return 'ההערה נוספה בהצלחה.';
  }

  private async getCustomer(customerId: string) {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
    });
    if (!customer) return { status: 'error', message: 'לקוח/ה לא נמצא/ה.' };

    const [appointments, lifecycles, projects, conversation] =
      await Promise.all([
        this.prisma.appointment.findMany({
          where: { customerId },
          orderBy: { startTime: 'desc' },
          take: 10,
        }),
        this.lifecycles.loadFor([customerId]),
        this.prisma.project.findMany({
          where: { customerId },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.conversation.findUnique({ where: { customerId } }),
      ]);
    const lifecycle = lifecycles.get(customerId) ?? 'lead';
    const active = projects.find(
      (p) => p.stage !== 'completed' && p.stage !== 'lost',
    );
    const stageLabel = (stage: string) =>
      PROJECT_STAGE_LABELS[stage as keyof typeof PROJECT_STAGE_LABELS] || stage;

    return {
      status: 'success',
      message: 'פרטי הלקוח/ה.',
      data: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        isVip: customer.isVip,
        lifecycle,
        lifecycleLabel: CUSTOMER_LIFECYCLE_LABELS[lifecycle],
        notes: customer.notes,
        activeProject: active
          ? {
              id: active.id,
              title: active.title,
              stage: active.stage,
              stageLabel: stageLabel(active.stage),
              quoteMin: active.quoteMin,
              quoteMax: active.quoteMax,
            }
          : null,
        projects: projects.map((p) => ({
          id: p.id,
          title: p.title,
          stage: p.stage,
          stageLabel: stageLabel(p.stage),
        })),
        conversation: conversation
          ? {
              id: conversation.id,
              status: conversation.status,
              state: conversation.state,
              stateLabel: conversationStateLabel(conversation.state),
              lastMessagePreview: conversation.lastMessagePreview || null,
              lastMessageAt: conversation.lastMessageAt?.toISOString() ?? null,
            }
          : null,
        recentAppointments: appointments.map((a) => {
          const kind = a.kind ?? 'session';
          return {
            id: a.id,
            kind,
            kindLabel: KIND_LABELS[kind] ?? kind,
            date: toYmd(a.startTime),
            timeSlot: minutesToTimeString(
              a.startTime.getHours() * 60 + a.startTime.getMinutes(),
            ),
            status: a.status,
            tattooDescription: a.tattooDescription || null,
          };
        }),
      },
    };
  }
}
