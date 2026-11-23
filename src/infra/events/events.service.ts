import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import type { DomainEvent } from './domain-event.js';

export interface InboundMessageEvent {
  conversationId: string;
  customerId: string;
  wamid: string;
}

/**
 * In-process event bus behind the SSE stream and internal service-to-service domain signals.
 * One API instance serves the studio, so a Subject is enough.
 */
@Injectable()
export class EventsService {
  private readonly subject = new Subject<DomainEvent>();
  private readonly inboundSubject = new Subject<InboundMessageEvent>();

  /** Emits domain events destined for the SSE stream to the companion app. */
  emit(event: DomainEvent): void {
    this.subject.next(event);
  }

  get stream(): Observable<DomainEvent> {
    return this.subject.asObservable();
  }

  /** Emits an internal signal that an inbound customer message arrived for bot processing. */
  emitInbound(event: InboundMessageEvent): void {
    this.inboundSubject.next(event);
  }

  get inboundStream(): Observable<InboundMessageEvent> {
    return this.inboundSubject.asObservable();
  }
}
