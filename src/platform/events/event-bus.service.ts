import { Injectable, Logger } from '@nestjs/common';
import type { AppointmentStatus } from '../../generated/prisma/client.js';

/**
 * What one module tells the others after its change committed. Ids only. A module that must react
 * subscribes with `on`; the emitter never imports it. Rule 7: a rule that has to hold inside the
 * transaction is a direct call, not an event.
 */
export interface AppEvents {
  'staff.deactivated': { staffId: string };
  /** A Google sign-in brought calendar access for the member (the calendar's own connect flow syncs by itself). */
  'staff.google-calendar-connected': { staffId: string };
  'appointment.changed': { appointmentId: string };
  /** Staff booked the appointment in the app, or confirmed one that waited; `from` is null for a new one. */
  'appointment.confirmed-by-staff': {
    appointmentId: string;
    from: AppointmentStatus | null;
  };
  /** The booking engine (the bot, a timer) committed moves of these appointments; only listeners that mirror the row elsewhere (Google Calendar) need it. */
  'appointment.engine-moved': { appointmentIds: string[] };
  /** The bot may answer again (staff handed the conversation back, a pause ended): it answers what the customer left unanswered. */
  'bot.turn-requested': {
    conversationId: string;
  };
  /** A customer's message was stored; `botShouldAnswer` says the conversation is the bot's, not staff's. */
  'message.received': {
    conversationId: string;
    customerId: string;
    wamid: string;
    botShouldAnswer: boolean;
  };
  /** A message the bot sent never reached the customer (Meta's `failed` status); `explanation` says why, for staff. */
  'message.delivery-failed': {
    conversationId: string;
    messageId: string;
    explanation: string;
  };
  /** A health declaration came in and was filed on the customer; `token` names the form it answers, when the link carried one. */
  'health-form.filed': {
    customerId: string;
    token: string | null;
    flagged: boolean;
    signedAt: Date;
    answers: Record<string, unknown>;
  };
  /** Who answers the customer changed outside the engine (staff wrote, took or gave back the conversation in the app). */
  'conversation.control-moved': {
    conversationId: string;
    event: string;
    from: string;
    to: string;
  };
  /** Staff handed the appointment to another artist (or took it from one): whatever follows an appointment's artist hears it. */
  'appointment.artist-changed': {
    appointmentId: string;
    from: string | null;
    to: string | null;
  };
  /** Carries the slot because the row may already describe another time (a cancel that also moved it). */
  'appointment.slot-freed': {
    appointmentId: string;
    staffId: string | null;
    startTime: Date;
    durationMinutes: number;
  };
}

type Listener = (payload: unknown) => Promise<void> | void;

/** In-process, awaited, and a listener's error is logged, never thrown, so it cannot fail the caller. */
@Injectable()
export class EventBus {
  private readonly logger = new Logger(EventBus.name);
  private readonly listeners = new Map<keyof AppEvents, Listener[]>();

  on<K extends keyof AppEvents>(
    type: K,
    handler: (payload: AppEvents[K]) => Promise<void> | void,
  ): void {
    const list = this.listeners.get(type) ?? [];
    list.push((payload) => handler(payload as AppEvents[K]));
    this.listeners.set(type, list);
  }

  async publish<K extends keyof AppEvents>(
    type: K,
    payload: AppEvents[K],
  ): Promise<void> {
    for (const listener of this.listeners.get(type) ?? []) {
      try {
        await listener(payload);
      } catch (error) {
        this.logger.error(
          `a listener of ${type} failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}
