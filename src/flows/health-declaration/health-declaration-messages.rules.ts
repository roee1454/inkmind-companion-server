import {
  HEBREW_DAYS_LONG,
  formatDurationHebrew,
} from '../../platform/common/time/date-utils.js';
import { minutesToTimeString } from '../../platform/common/time/time-intervals.js';
import { customerCancellationPolicyText } from '../../domain/settings/policy/cancellation-policy.rules.js';
import { STUDIO_LOCATION_TEXT } from '../../domain/whatsapp/customer-text.rules.js';

const LOCATION_LINE = `📍 איפה: ${STUDIO_LOCATION_TEXT}`;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Whether the 24-hour window is open: by the stored expiry, else by the last message, and open when nothing says otherwise. */
export function isWindowOpen(
  conversation: {
    whatsappWindowExpiresAt: Date | null;
    lastMessageAt: Date | null;
  },
  now: number,
): boolean {
  const expires = conversation.whatsappWindowExpiresAt?.getTime();
  const last = conversation.lastMessageAt?.getTime() ?? 0;
  const recent = Boolean(last && now - last < DAY_MS);
  const expired = Boolean(expires && expires <= now);
  return Boolean(
    (expires && expires > now) || (!expired && recent) || !expires,
  );
}

export interface HealthDeclarationMessageInput {
  kind: 'consultation' | 'session' | 'touch_up';
  startTime: Date;
  staffName: string | null;
  durationMinutes: number | null;
  /** What the customer pays to lock the booking (`depositDue`); 0 = the booking is confirmed now. */
  depositDue: number;
  priceMin: number | null;
  priceMax: number | null;
  settings: {
    paymentInstructions: string | null;
    cancellationCutoffHours: number | null;
  };
}

/** The messages that tell the customer their declaration arrived: the confirmation of a booking without a deposit, or the summary and the deposit request. */
export function healthDeclarationMessages(
  input: HealthDeclarationMessageInput,
): string[] {
  const start = input.startTime;
  const whenLine = `🗓 מועד: ${HEBREW_DAYS_LONG[start.getDay()] || 'יום א׳'}, ${start.getDate()}.${start.getMonth() + 1} בשעה ${minutesToTimeString(start.getHours() * 60 + start.getMinutes())}${input.staffName ? ` אצל ${input.staffName}` : ''}`;
  const durationLabel =
    input.kind === 'consultation'
      ? 'עד שעה'
      : formatDurationHebrew(input.durationMinutes || 120);
  const { priceMin, priceMax } = input;
  const priceRange =
    priceMin && priceMax
      ? priceMin === priceMax
        ? `₪${priceMin}`
        : `₪${priceMin}–${priceMax}`
      : '';
  if (input.depositDue <= 0 && input.kind === 'consultation')
    return [
      [
        'איזה יופי, הצהרת הבריאות נקלטה בהצלחה! ✅',
        '',
        'פגישת הייעוץ מאושרת ביומן:',
        whenLine,
        '⏱ משך משוער: עד שעה',
        LOCATION_LINE,
        '',
        'נשלח לך תזכורת מסודרת לפני המפגש. מחכים לראותך! ✨',
      ].join('\n'),
    ];
  if (input.depositDue <= 0)
    return [
      [
        'איזה יופי, הצהרת הבריאות נקלטה בהצלחה! ✅',
        '',
        'התור מאושר ביומן:',
        whenLine,
        `⏱ משך משוער: ${durationLabel}.`,
        priceRange ? `💰 מחיר משוער: ${priceRange}.` : '',
        LOCATION_LINE,
        '',
        'נשלח לך תזכורת מסודרת לפני התור. נתראה בקרוב! ✨',
      ]
        .filter(Boolean)
        .join('\n'),
    ];
  const { settings } = input;
  return [
    [
      'איזה יופי, הצהרת הבריאות נקלטה בהצלחה! ✅',
      '',
      'הנה סיכום פרטי התור לשריון:',
      whenLine,
      `⏱ משך משוער: ${durationLabel}.`,
      priceRange ? `💰 מחיר משוער: ${priceRange}.` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    [
      `לשריון סופי של התור יש להעביר מקדמה על סך ₪${input.depositDue}:`,
      settings.paymentInstructions
        ? `\n📲 לתשלום (ביט / PayBox / העברה):\n${settings.paymentInstructions}`
        : '',
      `\n📌 ${customerCancellationPolicyText(settings.cancellationCutoffHours ?? 48)}`,
      '\nרק שולחים כאן צילום מסך של האסמכתה ונועלים את התור רשמית! 🙌',
    ]
      .filter(Boolean)
      .join('\n'),
  ];
}
