import type { AppointmentKind, DepositState, HealthFormState } from '../../../../generated/prisma/enums.js';
import type { AppointmentMachineState } from '../../../../domain/appointments/machine/machine.rules.js';
import { KIND_LABEL, slotVars, yourWords } from '../text.rules.js';

/** An appointment as a reply may state it. */
export interface BookedAppointment {
  kind: AppointmentKind;
  start: Date;
  artistName: string | null;
  /** B-28: who it is for when it is not the customer. */
  participant: string | null;
  state: AppointmentMachineState;
  deposit: DepositState | null;
  form: HealthFormState | null;
}

/** Opens the fact about an appointment that was cancelled: with it a reply may say so. */
export const ALREADY_CANCELLED = 'תור שכבר בוטל';

/** "יום שישי 25.12 ב־10:00". */
export function dayAndHour(start: Date): string {
  const v = slotVars(start);
  return `יום ${v.weekday} ${v.date} ב־${v.time}`;
}

/** The appointment in one line, with what a held one still waits for: the studio approved its time already. */
export function bookedLine(a: BookedAppointment): string {
  const missing = [
    ...(a.form === 'sent' ? ['חסרה הצהרת בריאות'] : a.form === 'staff_review' ? ['הצהרת הבריאות בבדיקה'] : []),
    ...(a.deposit === 'awaiting_form' || a.deposit === 'required' ? ['המקדמה עוד לא שולמה'] : a.deposit === 'proof_received' ? ['התשלום בבדיקה'] : []),
  ];
  const state = a.state === 'held' ? ` (המועד אושר ושמור, עוד לא סופי${missing.length ? `: ${missing.join(', ')}` : ''})` : a.state === 'confirmed' ? ' (סופי)' : '';
  return `${KIND_LABEL[a.kind]} ב${dayAndHour(a.start)}${a.artistName ? ` אצל ${a.artistName}` : ''}${a.participant ? `, בשביל ${yourWords(a.participant)}` : ''}${state}`;
}
