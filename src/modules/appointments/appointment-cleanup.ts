import type { Appointment } from '../../generated/prisma/client.js';
import { enqueueOutbox } from '../../platform/outbox/outbox.service.js';
import type { Tx } from '../../platform/prisma/prisma.service.js';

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
  await enqueueOutbox(
    tx,
    'gcal_delete_event',
    {
      appointmentId: appointment.id,
      staffId: appointment.staffId,
      googleEventId: appointment.googleEventId,
    },
    now,
  );
}
