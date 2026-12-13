/**
 * What changed, never the content: events carry ids so the app refetches what it shows. That also
 * keeps them free of anything a staff member is not allowed to see. Emitted after the change commits.
 */
export type DomainEvent =
  | { type: 'message.created'; conversationId: string; messageId: string }
  /** A stored message changed (delivery status, transcript). */
  | { type: 'message.updated'; conversationId: string; messageId: string }
  | { type: 'conversation.updated'; conversationId: string }
  | { type: 'appointment.updated'; appointmentId: string }
  | { type: 'notification.created'; notificationId: string }
  /** Read state or deletion changed; the app refetches the list and the unread count. */
  | { type: 'notification.changed' }
  | { type: 'customer.updated'; customerId: string }
  | { type: 'staff.updated'; staffId: string }
  /**
   * Something in this table was written (insert, update or delete), however it happened, cascades
   * included. A catch-all so no screen needs its own event: the app refetches what shows that table.
   */
  | { type: 'data.changed'; table: string };

export type DomainEventType = DomainEvent['type'];
