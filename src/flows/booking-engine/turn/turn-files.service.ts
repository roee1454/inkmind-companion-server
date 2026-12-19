import { Injectable } from '@nestjs/common';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { TurnReads } from './reads.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import type { Tx } from '../../../platform/prisma/prisma.service.js';

/**
 * The customer's pictures of a turn. The webhook files every picture as an inspiration image before the engine knows what it is. A file taken as a
 * payment proof is a receipt: it is labelled so, and leaves the appointment's inspiration pictures.
 */
@Injectable()
export class TurnFiles {
  constructor(
    private readonly messages: MessagesService,
    private readonly appointments: AppointmentsService,
    private readonly requests: BookingRequestsService,
    private readonly reads: TurnReads,
  ) {}

  async fileAsReceipts(tx: Tx, appointmentId: string, messageIds: string[]): Promise<void> {
    await this.messages.categorize(tx, messageIds, 'verification');
    await this.appointments.dropReferences(tx, appointmentId, messageIds.map((id) => `/v1/messages/${id}/media`));
  }

  /**
   * B-73: photos in the message that opens a request are its references too, and so are the pictures sent before it existed,
   * whichever way it opened (new, resumed, next session). `referenced` is the request the message belongs to.
   */
  async keepAsReferences(tx: Tx, a: { opened: string | null; referenced: string | undefined; customerId: string; conversationId: string; now: Date; mediaIds: string[] }): Promise<void> {
    if (a.opened) {
      const earlier = await this.reads.looseImages(tx, a.customerId, a.conversationId, a.now, a.mediaIds);
      if (earlier.length) await this.requests.addReferences(tx, a.opened, earlier);
    }
    if (a.mediaIds.length && a.referenced) await this.requests.addReferences(tx, a.referenced, await this.reads.mediaKeys(tx, a.mediaIds));
  }
}
