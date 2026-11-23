import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import type { DomainEvent } from './domain-event.js';

/**
 * In-process event bus behind the SSE stream. One API instance serves the studio, so a Subject is
 * enough; a second instance would need Redis pub/sub here and nowhere else.
 */
@Injectable()
export class EventsService {
  private readonly subject = new Subject<DomainEvent>();

  emit(event: DomainEvent): void {
    this.subject.next(event);
  }

  get stream(): Observable<DomainEvent> {
    return this.subject.asObservable();
  }
}
