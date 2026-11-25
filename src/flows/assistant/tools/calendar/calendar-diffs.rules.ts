import type { Appointment } from '../../../../generated/prisma/client.js';
import { toYmd } from '../../../../platform/common/time/date-utils.js';
import { minutesToTimeString } from '../../../../platform/common/time/time-intervals.js';
import type { McpActionDiff } from '../../assistant.rules.js';

export const EXCEPTION_DIFF_ROW = {
  label: 'שימו לב',
  before: '—',
  after:
    'מחוץ לשעות הפעילות הרגילות / ביום סגור — נקבע כהחרגה חד-פעמית לאחר אישור בעל/ת התור',
};

export const dateTimeLabel = (d: Date) =>
  `${toYmd(d)} ${minutesToTimeString(d.getHours() * 60 + d.getMinutes())}`;

/** What the owner is shown before approving a session close; throws the reason when it cannot be closed. */
export function closeSessionDiff(
  appointment: Pick<Appointment, 'status' | 'kind' | 'startTime'> & {
    customer: { name: string | null };
    project: { title: string | null } | null;
  },
  input: {
    finalPrice: number | undefined;
    chargeWaived: boolean | undefined;
    payments: Array<{ method: string; amount: number }>;
    completesProject: boolean;
  },
): McpActionDiff {
  const { finalPrice, chargeWaived, payments, completesProject } = input;
  if (appointment.status === 'completed') throw new Error('הסשן כבר סגור.');
  if (appointment.status === 'cancelled')
    throw new Error('אי אפשר לסגור תור שבוטל.');
  if (appointment.kind === 'consultation')
    throw new Error('פגישת ייעוץ לא נסגרת בסגירת סשן — מעדכנים סטטוס להושלם.');
  if (!chargeWaived && !(finalPrice && finalPrice > 0))
    throw new Error(
      'יש לציין מחיר סופי לתור או לסמן ללא חיוב (chargeWaived: true).',
    );

  const rows = [
    {
      label: 'תור',
      before: `${dateTimeLabel(appointment.startTime)} (${appointment.status})`,
      after: 'הושלם (סגור)',
    },
    {
      label: 'מחיר סופי',
      before: '—',
      after: chargeWaived ? 'ללא חיוב (0 ₪)' : `₪${finalPrice}`,
    },
    {
      label: 'תשלומים שהתקבלו',
      before: '—',
      after:
        payments.length > 0
          ? payments.map((p) => `₪${p.amount} ב-${p.method}`).join(', ')
          : 'ללא תשלום נוסף',
    },
  ];
  if (completesProject)
    rows.push({ label: 'סיום פרויקט', before: 'פעיל', after: 'הפרויקט יושלם' });
  return {
    summary: `סגירת סשן — ${appointment.customer.name || 'לקוח ללא שם'} (${appointment.project?.title || 'פרויקט'})`,
    rows,
  };
}
