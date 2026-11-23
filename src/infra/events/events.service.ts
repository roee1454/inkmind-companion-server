import { Injectable, Logger } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import type { AppointmentChange, DomainEvent } from './domain-event.js';

type AppointmentChangeHandler = (change: AppointmentChange) => Promise<void>;

/**
 * In-process event bus. `emit` feeds the SSE stream; one API instance serves the studio, so a
 * Subject is enough (a second instance would need Redis pub/sub here and nowhere else).
 * `appointmentChanged` is the one fact other modules react to: the writer publishes it after the
 * transaction commits and each subscriber (Google sync, conversation, waitlist) handles it in turn.
 */
@Injectable()
export class EventsService {
  private readonly logger = new Logger(EventsService.name);
  private readonly subject = new Subject<DomainEvent>();
  private readonly appointmentHandlers: AppointmentChangeHandler[] = [];

  emit(event: DomainEvent): void {
    this.subject.next(event);
  }

  get stream(): Observable<DomainEvent> {
    return this.subject.asObservable();
  }

  onAppointmentChanged(handler: AppointmentChangeHandler): void {
    this.appointmentHandlers.push(handler);
  }

  /** Tells the app over SSE, then every subscriber. A subscriber's failure is logged and never fails the change that committed. */
  async appointmentChanged(change: AppointmentChange): Promise<void> {
    this.emit({
      type: 'appointment.updated',
      appointmentId: change.after.id,
    });
    const customerIds = new Set([
      change.after.customerId,
      ...(change.before ? [change.before.customerId] : []),
    ]);
    for (const customerId of customerIds)
      this.emit({ type: 'customer.updated', customerId });
    for (const handler of this.appointmentHandlers) {
      try {
        await handler(change);
      } catch (error) {
        this.logger.error(
          `reacting to the change of appointment ${change.after.id} failed: ${String(error)}`,
        );
      }
    }
  }
}
