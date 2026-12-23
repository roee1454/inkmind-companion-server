import type { AppointmentStatus } from '../../../generated/prisma/enums.js';

/** Why an artist cannot take an appointment at its time without staff saying "anyway". */
export type ArtistConflict =
  | 'studio_closed'
  | 'no_working_hours_configured'
  | 'outside_working_hours'
  | 'slot_taken';

const CONFLICT_TEXT: Record<ArtistConflict, (artist: string) => string> = {
  studio_closed: () => 'הסטודיו סגור ביום הזה.',
  no_working_hours_configured: (artist) =>
    `ל${artist} לא הוגדרו שעות עבודה.`,
  outside_working_hours: (artist) =>
    `השעה מחוץ לשעות העבודה של ${artist}.`,
  slot_taken: (artist) =>
    `ל${artist} יש כבר תור, חסימה או אירוע ביומן בשעה הזאת.`,
};

export function artistConflictText(
  conflict: ArtistConflict,
  artistName: string,
): string {
  return CONFLICT_TEXT[conflict](artistName);
}

/**
 * The new artist's calendar matters only for an appointment that is still to happen. One that took
 * place, was cancelled, or already stands as an exception is handed over as a correction of the record.
 */
export function artistCalendarMatters(
  appointment: {
    status: AppointmentStatus;
    startTime: Date;
    isException: boolean;
  },
  now: Date,
): boolean {
  return (
    (appointment.status === 'pending' || appointment.status === 'confirmed') &&
    !appointment.isException &&
    appointment.startTime > now
  );
}

/** What the team's notification says when an appointment changes hands. */
export function artistChangeNotice(input: {
  customerName: string;
  date: string;
  time: string;
  from: string | null;
  to: string | null;
}): { title: string; message: string } {
  const { customerName, date, time, from, to } = input;
  const when = `ב-${date} בשעה ${time}`;
  if (!to)
    return {
      title: 'תור נשאר בלי מקעקע',
      message: `התור של ${customerName} ${when} כבר לא משויך ל${from ?? 'מקעקע'}.`,
    };
  return {
    title: 'תור עבר למקעקע אחר',
    message: from
      ? `התור של ${customerName} ${when} עבר מ${from} ל${to}.`
      : `התור של ${customerName} ${when} שויך ל${to}.`,
  };
}
