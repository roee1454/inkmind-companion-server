import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { toYmd } from '../../../../platform/common/time/date-utils.js';
import {
  minutesToTimeString,
  timeStringToMinutes,
} from '../../../../platform/common/time/time-intervals.js';
import { parseWorkHours } from '../../../../domain/staff/staff.rules.js';
import { AssistantCalendarReads } from '../../reads/calendar-reads.service.js';
import { readTool } from '../../agent/tool.tools.js';
import type { AssistantToolSet } from '../../agent/tool.rules.js';
import {
  APPOINTMENT_STATUS_LABELS,
  KIND_LABELS,
} from '../../agent/labels.rules.js';
import { AppointmentAvailabilityService } from '../../../../domain/appointments/availability/availability.service.js';

const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const timeSlotOf = (d: Date) =>
  minutesToTimeString(d.getHours() * 60 + d.getMinutes());

@Injectable()
export class CalendarReadAssistantTools implements AssistantToolSet {
  readonly writeTools: ReadonlySet<string> = new Set();

  constructor(
    private readonly reads: AssistantCalendarReads,
    private readonly availability: AppointmentAvailabilityService,
  ) {}

  build() {
    return {
      list_appointments: readTool(
        'מציג רשימת תורים בטווח תאריכים נתון (כולל סוג התור: סשן, פגישת ייעוץ, או טאץ-אפ, ושיוך לפרויקט), עם אפשרות סינון לפי איש/אשת צוות.',
        z.object({
          fromDate: ymd.describe('תאריך התחלה YYYY-MM-DD'),
          toDate: ymd.describe('תאריך סיום YYYY-MM-DD (כולל)'),
          staffId: z
            .string()
            .optional()
            .describe('סינון לפי מזהה איש/אשת צוות ספציפי/ת'),
        }),
        async ({ fromDate, toDate, staffId }) => {
          const records = await this.reads.appointmentsBetween(
            new Date(`${fromDate}T00:00:00`),
            new Date(`${toDate}T23:59:59`),
            staffId,
          );
          const items = records.map((item) => {
            const kind = item.kind ?? 'session';
            return {
              id: item.id,
              kind,
              kindLabel: KIND_LABELS[kind] ?? kind,
              date: toYmd(item.startTime),
              timeSlot: timeSlotOf(item.startTime),
              durationMinutes: item.durationMinutes ?? 0,
              status: item.status,
              statusLabel:
                APPOINTMENT_STATUS_LABELS[item.status] || item.status,
              customerName: item.customer.name || 'לקוח ללא שם',
              customerId: item.customerId,
              staffName: item.staff?.name || null,
              staffId: item.staffId,
              projectId: item.projectId,
              projectTitle: item.project?.title || null,
              finalPrice: item.finalPrice,
              chargeWaived: item.chargeWaived,
              description: item.tattooDescription || null,
              depositPaid: item.payments.length > 0,
              depositAmount: item.depositAmount,
            };
          });
          return {
            status: 'success',
            message: `נמצאו ${items.length} תורים בטווח.`,
            data: items,
          };
        },
      ),

      find_free_slots: readTool(
        'מוצא חלונות פנויים אצל איש/אשת צוות בטווח ימים קדימה, לפי שעות הפעילות המוגדרות ותורים קיימים.',
        z.object({
          staffId: z.string().describe('מזהה איש/אשת הצוות'),
          fromDate: ymd.describe('תאריך התחלה YYYY-MM-DD'),
          days: z.number().int().min(1).max(30).default(7),
        }),
        async ({ staffId, fromDate, days }) => {
          const [schedule, workHours] = await Promise.all([
            this.availability.artistSchedule({ staffId, fromDate, days }),
            this.reads.workHoursOf(staffId),
          ]);
          const bookedByDay = new Map<string, Set<number>>();
          for (const entry of schedule) {
            const set = bookedByDay.get(entry.date) ?? new Set<number>();
            set.add(timeStringToMinutes(entry.timeSlot));
            bookedByDay.set(entry.date, set);
          }
          return {
            status: 'success',
            message: 'נמצאו שעות פעילות ותורים עבור איש/אשת הצוות.',
            data: {
              staffId,
              weeklyWorkingHours: parseWorkHours(workHours).map((w) => ({
                day: DAY_NAMES[w.dayOfWeek] || String(w.dayOfWeek),
                window: `${w.startTime}–${w.endTime}`,
              })),
              bookedSlotsByDay: Object.fromEntries(
                [...bookedByDay.entries()].map(([date, slots]) => [
                  date,
                  [...slots].sort((a, b) => a - b).map(minutesToTimeString),
                ]),
              ),
            },
          };
        },
      ),
    };
  }

  commit(toolName: string): Promise<string> {
    return Promise.reject(
      new Error(`Unknown calendar read action: ${toolName}`),
    );
  }
}
