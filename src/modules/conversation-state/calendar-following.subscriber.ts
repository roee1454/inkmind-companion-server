import { Injectable, type OnModuleInit } from '@nestjs/common';
import { SESSION_CLOSED_REASON } from '../scheduling/appointment.rules.js';
import type { AppointmentChange } from '../../infra/events/domain-event.js';
import { EventsService } from '../../infra/events/events.service.js';
import { ConversationAdvanceService } from './conversation-advance.service.js';
import { ConversationReconciler } from './conversation-reconciler.service.js';

/**
 * After staff change a customer's appointments (book, confirm, cancel, move, no-show, close a
 * session) their conversation follows the calendar at once. Changes by the bot or the system, and
 * by flows that move the conversation themselves, are left alone: the lifecycle tick is the safety
 * net for those.
 */
@Injectable()
export class CalendarFollowingSubscriber implements OnModuleInit {
  constructor(
    private readonly events: EventsService,
    private readonly advance: ConversationAdvanceService,
    private readonly reconciler: ConversationReconciler,
  ) {}

  onModuleInit(): void {
    this.events.onAppointmentChanged((change) => this.follow(change));
  }

  private async follow(change: AppointmentChange): Promise<void> {
    const { before, after, by, now } = change;
    if (by.actor !== 'staff' || change.conversationHandled) return;
    if (before && before.status !== after.status) {
      if (by.reason === SESSION_CLOSED_REASON)
        await this.advance.afterClosedSession(after, now);
      else if (after.status === 'no_show' || after.status === 'completed')
        await this.advance.afterManualStatus(after, after.status);
    }
    await this.reconciler.reconcileCustomer(
      before?.customerId ?? after.customerId,
      now,
    );
    if (before && before.customerId !== after.customerId)
      await this.reconciler.reconcileCustomer(after.customerId, now);
  }
}
