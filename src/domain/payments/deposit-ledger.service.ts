import { Injectable } from '@nestjs/common';
import type { Appointment } from '../../generated/prisma/client.js';
import type { PaymentMethod } from '../../generated/prisma/enums.js';
import type { Tx } from '../../platform/prisma/prisma.service.js';

/**
 * Keeps the payments ledger in step with an appointment's deposit (ported from
 * `pb_hooks/lib/payments.js`; the old `deposit_paid` flag is gone, the ledger is the only truth).
 * Marking the deposit paid records it, unmarking voids it, and editing the amount of a verified
 * deposit follows. Must run after the appointment row exists (the payment references it).
 */
@Injectable()
export class DepositLedgerService {
  /** The deposit's payments follow it to the appointment it moved to. */
  async moveDepositPayments(tx: Tx, depositId: string, appointmentId: string): Promise<void> {
    await tx.payment.updateMany({ where: { depositId }, data: { appointmentId } });
  }

  /** A file the customer sent while a deposit was open: a possible proof, waiting for staff (D1). */
  async recordProof(tx: Tx, proof: { projectId: string; appointmentId: string; depositId: string; amount: number; receiptUrl: string | null; now: Date }): Promise<void> {
    await tx.payment.create({
      data: {
        projectId: proof.projectId,
        appointmentId: proof.appointmentId,
        depositId: proof.depositId,
        kind: 'deposit',
        method: 'other',
        amount: proof.amount,
        status: 'pending_verification',
        receivedAt: proof.now,
        receiptUrl: proof.receiptUrl,
      },
    });
  }

  /**
   * Staff's verdict on the proofs waiting for them: a verified payment, a rejected one, or a file that was
   * not a payment at all (voided, D8). Returns the receipts it settled.
   */
  async settleProofs(tx: Tx, depositId: string, verdict: { status: 'verified' | 'rejected' | 'voided'; staffId?: string; now: Date }): Promise<string[]> {
    const pending = await tx.payment.findMany({ where: { depositId, status: 'pending_verification' }, select: { id: true, receiptUrl: true } });
    if (!pending.length) return [];
    const verified = verdict.status === 'verified' ? { verifiedAt: verdict.now, verifiedById: verdict.staffId ?? null } : {};
    await tx.payment.updateMany({ where: { id: { in: pending.map((p) => p.id) } }, data: { status: verdict.status, ...verified } });
    return pending.flatMap((p) => (p.receiptUrl ? [p.receiptUrl] : []));
  }

  /** What was paid on the spot when a session was closed. */
  async recordSessionPayments(
    tx: Tx,
    session: { projectId: string; appointmentId: string },
    payments: { method: PaymentMethod; amount: number }[],
    paidBy: { staffId: string; note: string | null; now: Date },
  ): Promise<void> {
    for (const payment of payments)
      await tx.payment.create({
        data: {
          projectId: session.projectId,
          appointmentId: session.appointmentId,
          kind: 'payment',
          method: payment.method,
          amount: payment.amount,
          status: 'verified',
          receivedAt: paidBy.now,
          verifiedById: paidBy.staffId,
          verifiedAt: paidBy.now,
          note: paidBy.note,
        },
      });
  }

  /**
   * @param paid what the writer asked for: true records the deposit, false voids it, undefined only
   *   lets a changed amount follow into an existing verified deposit.
   */
  async sync(
    tx: Tx,
    appointment: Pick<
      Appointment,
      'id' | 'projectId' | 'depositAmount' | 'paymentReceiptUrl'
    >,
    paid: boolean | undefined,
    now: Date = new Date(),
  ): Promise<void> {
    const verified = await this.verifiedDeposits(tx, appointment.id);
    const amount = appointment.depositAmount ?? 0;

    if (paid === true && verified.length === 0) {
      if (amount <= 0) return;
      await tx.payment.create({
        data: {
          projectId: appointment.projectId,
          appointmentId: appointment.id,
          kind: 'deposit',
          method: 'other',
          amount,
          status: 'verified',
          receivedAt: now,
          verifiedAt: now,
          receiptUrl: appointment.paymentReceiptUrl,
        },
      });
      return;
    }
    if (paid === false) {
      for (const payment of verified)
        await tx.payment.update({
          where: { id: payment.id },
          data: { status: 'voided' },
        });
      return;
    }
    if (amount > 0) {
      for (const payment of verified.filter((p) => p.amount !== amount))
        await tx.payment.update({
          where: { id: payment.id },
          data: { amount },
        });
    }
  }

  private verifiedDeposits(tx: Tx, appointmentId: string) {
    return tx.payment.findMany({
      where: { appointmentId, kind: 'deposit', status: 'verified' },
    });
  }
}
