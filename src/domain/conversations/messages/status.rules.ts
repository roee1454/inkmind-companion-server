/**
 * Rank used to ignore out-of-order status webhooks (a `read` may arrive before its `delivered`).
 * `failed` outranks everything so a failure is never overwritten.
 */
export const STATUS_RANK: Record<string, number> = {
  sent: 1,
  delivered: 2,
  read: 3,
  failed: 99,
};

/** Whether a status from Meta moves a message forward: unknown statuses and out-of-order ones do not. */
export function advancesStatus(
  current: string | null,
  incoming: string,
): boolean {
  const rank = STATUS_RANK[incoming];
  if (!rank) return false;
  return rank >= (STATUS_RANK[current ?? ''] ?? 0);
}
