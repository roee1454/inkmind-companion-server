import type { Appointment } from '../../generated/prisma/client.js';
import type { AppointmentKind } from '../../generated/prisma/enums.js';

export type AppointmentKindRef = Pick<Appointment, 'kind' | 'type'>;

/** Rows saved before `kind` existed may lack it; derive it from the legacy `type`. */
export const kindOf = (a: AppointmentKindRef): AppointmentKind =>
  a.kind ?? (a.type === 'sketch' ? 'consultation' : 'session');
