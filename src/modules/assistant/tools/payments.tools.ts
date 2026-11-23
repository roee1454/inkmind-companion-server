import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { toYmd } from '../../../platform/common/time/date-utils.js';
import { minutesToTimeString } from '../../../platform/common/time/time-intervals.js';
import {
  PaymentKind,
  PaymentMethod,
  PaymentStatus,
} from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { readTool, type AssistantToolSet } from '../assistant-tool.js';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const dayRange = (fromDate?: string, toDate?: string) =>
  fromDate && toDate
    ? {
        gte: new Date(`${fromDate}T00:00:00`),
        lte: new Date(`${toDate}T23:59:59`),
      }
    : undefined;

/** Read-only: payments are recorded through the booking and close-out flows, never by the assistant. */
@Injectable()
export class PaymentsAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set();

  constructor(private readonly prisma: PrismaService) {}

  build() {
    return {
      list_unpaid_deposits: readTool(
        'מציג תורים ופרויקטים פעילים (ממתינים/מאושרים) שעדיין לא שולמה או אומתה עבורם מקדמה, בטווח תאריכים אופציונלי.',
        z.object({
          fromDate: ymd.optional().describe('תאריך התחלה YYYY-MM-DD'),
          toDate: ymd.optional().describe('תאריך סיום YYYY-MM-DD'),
        }),
        async ({ fromDate, toDate }) => {
          const records = await this.prisma.appointment.findMany({
            where: {
              status: { in: ['pending', 'confirmed'] },
              startTime: dayRange(fromDate, toDate),
              // No verified deposit in the ledger: this is what `deposit_paid = false` meant.
              payments: { none: { kind: 'deposit', status: 'verified' } },
            },
            include: { customer: true, project: true },
            orderBy: { startTime: 'asc' },
          });
          const items = records.map((item) => ({
            appointmentId: item.id,
            customerName: item.customer.name || 'לקוח ללא שם',
            customerId: item.customerId,
            projectId: item.projectId,
            projectTitle: item.project?.title || null,
            date: toYmd(item.startTime),
            timeSlot: minutesToTimeString(
              item.startTime.getHours() * 60 + item.startTime.getMinutes(),
            ),
            depositAmount: item.depositAmount,
          }));
          return {
            status: 'success',
            message: `נמצאו ${items.length} תורים ללא מקדמה מאומתת.`,
            data: items,
          };
        },
      ),

      list_payments: readTool(
        'מציג את ספר התקבולים של הסטודיו (מקדמות, תשלומים רגילים והחזרים) מתוך ledger התשלומים, בטווח תאריכים אופציונלי.',
        z.object({
          fromDate: ymd.optional().describe('תאריך התחלה YYYY-MM-DD'),
          toDate: ymd.optional().describe('תאריך סיום YYYY-MM-DD'),
          kind: z
            .enum([...Object.values(PaymentKind), 'all'])
            .default('all')
            .optional()
            .describe('סוג התקבול'),
          method: z
            .enum([...Object.values(PaymentMethod), 'all'])
            .default('all')
            .optional(),
          status: z
            .enum([...Object.values(PaymentStatus), 'all'])
            .default('verified')
            .optional(),
        }),
        async ({
          fromDate,
          toDate,
          kind = 'all',
          method = 'all',
          status = 'verified',
        }) => {
          const rows = await this.prisma.payment.findMany({
            where: {
              status: status === 'all' ? undefined : status,
              kind: kind === 'all' ? undefined : kind,
              method: method === 'all' ? undefined : method,
              receivedAt: dayRange(fromDate, toDate),
            },
            include: { project: { include: { customer: true } } },
            orderBy: { receivedAt: { sort: 'desc', nulls: 'last' } },
          });
          let totalCollected = 0;
          let totalRefunded = 0;
          const items = rows.map((item) => {
            if (item.status === 'verified') {
              if (item.kind === 'refund') totalRefunded += item.amount;
              else totalCollected += item.amount;
            }
            return {
              paymentId: item.id,
              projectId: item.projectId,
              projectTitle: item.project.title || 'פרויקט כללי',
              customerId: item.project.customer.id,
              customerName: item.project.customer.name || 'לקוח ללא שם',
              appointmentId: item.appointmentId,
              kind: item.kind,
              method: item.method,
              amount: item.amount,
              status: item.status,
              receivedAt: toYmd(item.receivedAt ?? item.createdAt),
              receiptUrl: item.receiptUrl,
              note: item.note,
            };
          });
          const netTotal = totalCollected - totalRefunded;
          return {
            status: 'success',
            message: `נמצאו ${items.length} תקבולים בספר התשלומים · סה"כ נגבה ₪${totalCollected}, החזרים ₪${totalRefunded} (נטו: ₪${netTotal}).`,
            data: {
              items,
              summary: {
                totalCollected,
                totalRefunded,
                netTotal,
                count: items.length,
              },
            },
          };
        },
      ),
    };
  }

  commit(toolName: string): Promise<string> {
    return Promise.reject(new Error(`Unknown payments action: ${toolName}`));
  }
}
