import type { Appointment } from '../../generated/prisma/client.js';
import type { Tx } from '../../infra/prisma/tx.js';

/**
 * What must happen to the rows that point at an appointment before it goes away (ported from
 * `pb_hooks/lib/data-integrity.js`). Run inside the delete's transaction, also for appointments
 * removed because their customer is deleted.
 *
 * Waitlist entries hold two optional pointers at appointments, which the database would silently
 * unset and leave the entry in a status that no longer makes sense:
 * - currentAppointment: the customer's own booking they wanted to move earlier. With the booking
 *   gone there's nothing to move, so the entry is cancelled.
 * - offeredAppointment: a freed slot offered to someone else. The offer is void, so that customer
 *   goes back to waiting for the next slot.
 */
export async function releaseWaitlistEntries(
  tx: Tx,
  appointmentId: string,
): Promise<void> {
  await tx.waitlistEntry.updateMany({
    where: {
      currentAppointmentId: appointmentId,
      status: { in: ['watching', 'offered'] },
    },
    data: { status: 'cancelled', offeredAppointmentId: null },
  });
  // Offers of this slot to other customers (a null current pointer counts as "not this one").
  const offeredToOthers = {
    offeredAppointmentId: appointmentId,
    OR: [
      { currentAppointmentId: null },
      { currentAppointmentId: { not: appointmentId } },
    ],
  };
  await tx.waitlistEntry.updateMany({
    where: { ...offeredToOthers, status: 'offered' },
    data: { status: 'watching', offeredAppointmentId: null },
  });
  await tx.waitlistEntry.updateMany({
    where: offeredToOthers,
    data: { offeredAppointmentId: null },
  });
}

/**
 * The appointment row is gone by the time the worker runs, so everything the Google delete needs
 * is snapshotted into the payload now.
 */
export async function enqueueGoogleEventDeletion(
  tx: Tx,
  appointment: Pick<Appointment, 'id' | 'googleEventId' | 'staffId'>,
  now: Date = new Date(),
): Promise<void> {
  if (!appointment.googleEventId || !appointment.staffId) return;
  await tx.outboxEvent.create({
    data: {
      kind: 'gcal_delete_event',
      payload: {
        appointmentId: appointment.id,
        staffId: appointment.staffId,
        googleEventId: appointment.googleEventId,
      },
      status: 'pending',
      attempts: 0,
      availableAt: now,
    },
  });
}

/**
 * Asks the outbox to bring the artist's Google calendar in line with this appointment. Written in
 * the change's own transaction, so a committed change is never left unsynced if the process dies
 * before it reacts; the handler reads the appointment as it is then, so repeated rows are harmless.
 * Appointments that are not in Google and could not be are skipped.
 */
export async function enqueueGoogleSync(
  tx: Tx,
  appointment: Pick<Appointment, 'id' | 'staffId' | 'status' | 'googleEventId'>,
  now: Date,
): Promise<void> {
  const inGoogle =
    appointment.status === 'confirmed' || appointment.googleEventId;
  if (!appointment.staffId || !inGoogle) return;
  const waiting = await tx.outboxEvent.count({
    where: {
      kind: 'gcal_sync_appointment',
      status: 'pending',
      payload: { path: ['appointmentId'], equals: appointment.id },
    },
  });
  if (waiting > 0) return;
  await tx.outboxEvent.create({
    data: {
      kind: 'gcal_sync_appointment',
      payload: { appointmentId: appointment.id },
      status: 'pending',
      attempts: 0,
      availableAt: now,
    },
  });
}
