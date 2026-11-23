import {
  formatDurationHebrew,
  weekdayDateTimeLabel,
} from '../../common/time/date-utils.js';
import { hasDeposit } from '../../common/domain/deposit.js';
import type { AppointmentFacts } from '../scheduling/appointment-facts.js';
import {
  HEALTH_RECEIVED_HEADLINE,
  locationLine,
} from '../settings/studio-copy.js';

/** A consultation with no deposit is booked as soon as the declaration is in; anything else goes on to the deposit. */
export function isFreeSketch(
  appointment: Pick<AppointmentFacts, 'kind' | 'depositAmount'> | null,
): boolean {
  return appointment?.kind === 'consultation' && !hasDeposit(appointment);
}

export interface HealthReceivedInput {
  appointment: AppointmentFacts | null;
  freeSketch: boolean;
  depositAmount: number;
  paymentInstructions: string | null;
  cancellationPolicyText: string;
  locationText: string;
}

const priceRangeOf = (a: AppointmentFacts): string => {
  const { priceMin, priceMax } = a;
  if (!priceMin || !priceMax) return '';
  return priceMin === priceMax ? `₪${priceMin}` : `₪${priceMin}–${priceMax}`;
};

/**
 * What the customer is told once their declaration is in: a free sketch is confirmed, anything else gets
 * the booking summary and then how to pay the deposit.
 */
export function healthReceivedMessages(input: HealthReceivedInput): string[] {
  const a = input.appointment;
  const whenLine = a
    ? `🗓 מועד: ${weekdayDateTimeLabel(a.startTime)}${a.staffName ? ` אצל ${a.staffName}` : ''}`
    : '';

  if (input.freeSketch)
    return [
      [
        HEALTH_RECEIVED_HEADLINE,
        '',
        'פגישת הייעוץ מאושרת ביומן:',
        ...(whenLine ? [whenLine] : []),
        '⏱ משך משוער: עד שעה',
        locationLine(input.locationText),
        '',
        'נשלח לך תזכורת מסודרת לפני המפגש. מחכים לראותך! ✨',
      ].join('\n'),
    ];

  const durationLine = a
    ? `⏱ משך משוער: ${a.kind === 'consultation' ? 'עד שעה' : formatDurationHebrew(a.durationMinutes)}.`
    : '';
  const price = a ? priceRangeOf(a) : '';
  return [
    [
      HEALTH_RECEIVED_HEADLINE,
      '',
      'הנה סיכום פרטי התור לשריון:',
      whenLine,
      durationLine,
      price ? `💰 מחיר משוער: ${price}.` : '',
    ]
      .filter(Boolean)
      .join('\n'),
    [
      `לשריון סופי של התור יש להעביר מקדמה על סך ₪${input.depositAmount}:`,
      input.paymentInstructions
        ? `\n📲 לתשלום (ביט / PayBox / העברה):\n${input.paymentInstructions}`
        : '',
      `\n📌 ${input.cancellationPolicyText}`,
      '\nרק שולחים כאן צילום מסך של האסמכתה ונועלים את התור רשמית! 🙌',
    ]
      .filter(Boolean)
      .join('\n'),
  ];
}
