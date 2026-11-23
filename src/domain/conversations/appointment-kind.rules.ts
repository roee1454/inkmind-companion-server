import type { Appointment } from '../../generated/prisma/client.js';
import type { AppointmentKind } from '../../generated/prisma/enums.js';

/**
 * Rows saved before `kind` existed may lack it; derive it from the legacy `type`. It sits here, below
 * every module that reads it, until `Appointment.type` is removed (BC-001), which deletes this file.
 */
export const kindOf = (
  a: Pick<Appointment, 'kind' | 'type'>,
): AppointmentKind =>
  a.kind ?? (a.type === 'sketch' ? 'consultation' : 'session');
