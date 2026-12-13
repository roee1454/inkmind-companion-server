import { Controller, MessageEvent, Sse } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProduces,
  ApiTags,
} from '@nestjs/swagger';
import { interval, map, merge, Observable } from 'rxjs';
import { ApiProblems } from '../common/http/api-problems.decorator.js';
import { EventsService } from './events.service.js';

const HEARTBEAT_MS = 25_000;

@ApiTags('events')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Sse()
  @ApiProduces('text/event-stream')
  @ApiOperation({
    summary: 'Live change stream (Server-Sent Events)',
    description:
      'Send the Bearer token in the Authorization header (browser EventSource cannot; use a fetch-based client). ' +
      'Each event is named by its type and carries ids only: `message.created {conversationId, messageId}`, `message.updated {conversationId, messageId}`, ' +
      '`conversation.updated {conversationId}`, `appointment.updated {appointmentId}`, `notification.created {notificationId}`, ' +
      '`notification.changed`, `customer.updated {customerId}`, `staff.updated {staffId}`, and `data.changed {table}` for any database write (the table name, such as `payments`, `projects`, `settings`; cascades included), so a screen can refetch without a dedicated event. A `heartbeat` event arrives every 25 seconds. ' +
      'After a reconnect, refetch what is on screen: events are not replayed.',
  })
  stream(): Observable<MessageEvent> {
    const changes = this.events.stream.pipe(
      map((event): MessageEvent => ({ type: event.type, data: event })),
    );
    const heartbeat = interval(HEARTBEAT_MS).pipe(
      map((): MessageEvent => ({ type: 'heartbeat', data: {} })),
    );
    return merge(changes, heartbeat);
  }
}
