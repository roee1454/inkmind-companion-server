interface DepositFacts {
  depositAmount?: number | null;
  /** A verified deposit exists in the payments ledger. */
  depositPaid?: boolean;
}

/** A deposit is asked for this appointment. */
export const hasDeposit = (a: Pick<DepositFacts, 'depositAmount'>): boolean =>
  (a.depositAmount ?? 0) > 0;

/** No deposit is due, or it was received. */
export const isDepositSettled = (a: DepositFacts): boolean =>
  !hasDeposit(a) || Boolean(a.depositPaid);
