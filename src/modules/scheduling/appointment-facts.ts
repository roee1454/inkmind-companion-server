import type { Appointment } from '../../generated/prisma/client.js';

/** What the texts sent to a customer say about their appointment. */
export type AppointmentFacts = Pick<
  Appointment,
  | 'startTime'
  | 'kind'
  | 'durationMinutes'
  | 'depositAmount'
  | 'priceMin'
  | 'priceMax'
  | 'tattooDescription'
> & { staffName: string | null };

export function appointmentFacts(
  a: Appointment & { staff?: { name: string } | null },
): AppointmentFacts {
  return {
    startTime: a.startTime,
    staffName: a.staff?.name ?? null,
    kind: a.kind,
    durationMinutes: a.durationMinutes,
    depositAmount: a.depositAmount,
    priceMin: a.priceMin,
    priceMax: a.priceMax,
    tattooDescription: a.tattooDescription,
  };
}
