import { Injectable } from '@nestjs/common';
import type { Tx } from '../../../platform/prisma/prisma.service.js';
import { computeProjectBalance } from './balance.rules.js';
import { toLedgerAppointment, toLedgerPayment } from './ledger.mapper.js';

/** Deposits whose money is not the customer's to use: kept by the studio, or waiting for staff to decide. */
const NOT_CREDIT = ['forfeited', 'to_settle'] as const;

/** What the customer already paid towards a project's first session, such as the deposit of its consultation. */
@Injectable()
export class ProjectCredit {
  /** Zero once the project has a session: its own deposit and price are settled with the session, not here. */
  async beforeFirstSession(tx: Tx, projectId: string): Promise<number> {
    const appointments = await tx.appointment.findMany({ where: { projectId } });
    if (appointments.some((a) => a.kind === 'session' && a.status !== 'cancelled' && a.status !== 'no_show')) return 0;
    const payments = await tx.payment.findMany({ where: { projectId, OR: [{ depositId: null }, { deposit: { state: { notIn: [...NOT_CREDIT] } } }] } });
    return computeProjectBalance(appointments.map(toLedgerAppointment), payments.map(toLedgerPayment)).credit;
  }
}
