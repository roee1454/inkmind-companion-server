import { Injectable } from '@nestjs/common';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { TurnReads } from './reads.service.js';
import { MessagesService } from '../../../domain/conversations/messages/messages.service.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { DepositLedgerService } from '../../../domain/payments/deposit-ledger.service.js';
import type { EngineStep } from '../booking-engine.rules.js';
import { BookingEngineService } from '../booking-engine.service.js';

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
    private readonly engine: BookingEngineService,
    private readonly ledger: DepositLedgerService,
  ) {}

  /**
   * D1: the deposit takes the files as a proof, and the ledger keeps one payment waiting for staff. Several
   * screenshots of one transfer are one payment, never the deposit counted twice (B-04); a deposit that already has
   * a proof waiting gets no second payment.
   */
  async takeProof(tx: Tx, steps: EngineStep[], deposit: { id: string; amount: number; appointmentId: string }, mediaIds: string[], now: Date) {
    const r = await this.engine.deposit(tx, steps, deposit.id, 'proof_submitted', 'customer');
    if (!r.ok) return;
    if ((await tx.payment.count({ where: { depositId: deposit.id, status: 'pending_verification' } })) > 0) return;
    const { projectId } = await tx.appointment.findUniqueOrThrow({ where: { id: deposit.appointmentId }, select: { projectId: true } });
    await this.ledger.recordProof(tx, { projectId, appointmentId: deposit.appointmentId, depositId: deposit.id, amount: deposit.amount, receiptUrl: mediaIds[0] ? `/v1/messages/${mediaIds[0]}/media` : null, now });
    await this.fileAsReceipts(tx, deposit.appointmentId, mediaIds);
  }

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
