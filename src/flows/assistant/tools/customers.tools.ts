import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { toYmd } from '../../../platform/common/time/date-utils.js';
import { minutesToTimeString } from '../../../platform/common/time/time-intervals.js';
import { CustomersService } from '../../../domain/customers/customers.service.js';
import { conversationStateLabel } from '../../../domain/conversations/staff-attention/staff-attention.rules.js';
import { PROJECT_STAGE_LABELS } from '../../../domain/projects/project-labels.rules.js';
import { AssistantCustomerReads } from '../assistant-customer-reads.service.js';
import { readTool, writeTool } from '../assistant-tool.tools.js';
import type {
  AssistantToolContext,
  AssistantToolSet,
} from '../assistant-tool.rules.js';
import type { McpActionDiff } from '../assistant.rules.js';
import {
  CUSTOMER_LIFECYCLE_LABELS,
  KIND_LABELS,
} from '../assistant-labels.rules.js';

@Injectable()
export class CustomersAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set(['add_customer_note']);

  constructor(
    private readonly reads: AssistantCustomerReads,
    private readonly customers: CustomersService,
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
          const customer = await this.reads.customer(customerId);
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
    await this.customers.addNote(customerId, note, new Date());
    return 'ההערה נוספה בהצלחה.';
  }

  private async getCustomer(customerId: string) {
    const file = await this.reads.file(customerId);
    if (!file) return { status: 'error', message: 'לקוח/ה לא נמצא/ה.' };
    const { customer, appointments, lifecycle, projects, conversation } = file;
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
