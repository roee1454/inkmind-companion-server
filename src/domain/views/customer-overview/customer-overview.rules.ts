import type { LedgerPayment } from '../../projects/ledger/balance.rules.js';
import type { PipelineProject } from '../../projects/pipeline/pipeline.rules.js';

export interface OverviewPayment extends LedgerPayment {
  project: string;
  createdAt: string;
}

export interface CustomerPaymentRow extends LedgerPayment {
  projectId: string;
  projectTitle: string;
  createdAt: string;
}

/** The customer card's projects and money tabs. */
export interface CustomerOverview {
  conversationId: string | null;
  projects: PipelineProject[];
  payments: CustomerPaymentRow[];
  totals: {
    /** Verified deposits and payments, net of verified refunds. */
    paid: number;
    due: number;
    credit: number;
    /** Receipts the customer sent that nobody checked yet. */
    awaitingVerification: number;
  };
}

function paymentDate(
  payment: Pick<CustomerPaymentRow, 'receivedAt' | 'createdAt'>,
): string {
  return payment.receivedAt ?? payment.createdAt;
}

/**
 * Shapes the customer card from the customer's projects (already permission-filtered by
 * buildPipeline) and their payments. A payment on a project the viewer can't see is dropped with
 * it, so an artist never learns what a colleague's piece cost.
 */
export function buildCustomerOverview(
  projects: PipelineProject[],
  payments: OverviewPayment[],
  conversationId: string | null,
): CustomerOverview {
  const titles = new Map(projects.map((p) => [p.projectId, p.title]));

  const rows: CustomerPaymentRow[] = payments
    .filter((p) => titles.has(p.project))
    .map(({ project, ...payment }) => ({
      ...payment,
      projectId: project,
      projectTitle: titles.get(project) || 'ללא כותרת',
    }))
    .sort((a, b) => paymentDate(b).localeCompare(paymentDate(a)));

  const verified = rows.filter((p) => p.status === 'verified');
  const paid = verified.reduce(
    (sum, p) => sum + (p.kind === 'refund' ? -p.amount : p.amount),
    0,
  );

  return {
    conversationId,
    projects,
    payments: rows,
    totals: {
      paid,
      due: projects.reduce((sum, p) => sum + p.due, 0),
      credit: projects.reduce((sum, p) => sum + p.credit, 0),
      awaitingVerification: rows.filter(
        (p) => p.status === 'pending_verification',
      ).length,
    },
  };
}
