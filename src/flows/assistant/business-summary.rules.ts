export interface BusinessSummary {
  totalAppointments: number;
  countsByStatus: Record<string, number>;
  depositRevenueIls: number;
  collectedRevenueIls: number;
  billedRevenueIls: number;
  noShowRatePercent: number;
}

/** Billed is what completed sessions were priced at; collected is what the ledger verified (refunds count against it). */
export function summarizeBusiness(input: {
  appointments: Array<{ status: string; finalPrice: number | null }>;
  payments: Array<{ kind: string; amount: number }>;
  depositsIls: number;
}): BusinessSummary {
  const countsByStatus: Record<string, number> = {};
  let billedRevenueIls = 0;
  for (const item of input.appointments) {
    countsByStatus[item.status] = (countsByStatus[item.status] || 0) + 1;
    if (item.status === 'completed' && item.finalPrice)
      billedRevenueIls += item.finalPrice;
  }
  const collectedRevenueIls = input.payments.reduce(
    (sum, p) => sum + (p.kind === 'refund' ? -p.amount : p.amount),
    0,
  );
  const resolved =
    (countsByStatus.completed || 0) + (countsByStatus.no_show || 0);
  return {
    totalAppointments: input.appointments.length,
    countsByStatus,
    depositRevenueIls: input.depositsIls,
    collectedRevenueIls,
    billedRevenueIls,
    noShowRatePercent:
      resolved > 0
        ? Math.round(((countsByStatus.no_show || 0) / resolved) * 100)
        : 0,
  };
}
