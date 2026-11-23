import type { Appointment } from '../../generated/prisma/client.js';
import type { Attribution } from '../../common/domain/attribution.js';

/**
 * What changed, never the content: events carry ids so the app refetches what it shows. That also
 * keeps them free of anything a staff member is not allowed to see. Emitted after the change commits.
 */
export type DomainEvent =
  | { type: 'message.created'; conversationId: string; messageId: string }
  | { type: 'conversation.updated'; conversationId: string }
  | { type: 'appointment.updated'; appointmentId: string }
  | { type: 'notification.created'; notificationId: string }
  /** Read state or deletion changed; the app refetches the list and the unread count. */
  | { type: 'notification.changed' }
  | { type: 'customer.updated'; customerId: string }
  | { type: 'staff.updated'; staffId: string };

export type DomainEventType = DomainEvent['type'];

/**
 * A committed change to an appointment, handed to everything that reacts to one (see
 * `EventsService.onAppointmentChanged`). Unlike the SSE events it carries the rows, so a reaction
 * can tell what moved.
 */
export interface AppointmentChange {
  /** Null when the appointment was just created. */
  before: Appointment | null;
  after: Appointment;
  by: Attribution;
  /** The writer moves the customer's conversation itself in the same step, so it must not follow the calendar. */
  conversationHandled: boolean;
  now: Date;
}
