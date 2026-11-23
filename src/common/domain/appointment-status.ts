import type { AppointmentStatus } from '../../generated/prisma/enums.js';

/** A session without an explicit length is booked for two hours. */
export const DEFAULT_APPOINTMENT_MINUTES = 120;

/** An appointment that still holds its slot: waiting for confirmation or confirmed. */
export const ACTIVE_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  'pending',
  'confirmed',
];
