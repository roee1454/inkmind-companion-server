/**
 * A position in the change log: the writing transaction's id, then the row's sequence number. Rows are read
 * in this order, and only from transactions that have finished, so no row can later appear behind a cursor
 * a client already holds (a sequence number alone is taken at insert, not at commit, and would skip a late
 * commit). Sent to clients as `"<tx>:<seq>"`.
 */
export interface Cursor {
  tx: bigint;
  seq: bigint;
}

export function formatCursor(c: Cursor): string {
  return `${c.tx}:${c.seq}`;
}

/** `null` for anything that is not two whole non-negative numbers. */
export function parseCursor(raw: string): Cursor | null {
  const m = /^(\d{1,20}):(\d{1,20})$/.exec(raw);
  return m ? { tx: BigInt(m[1]), seq: BigInt(m[2]) } : null;
}

export function cursorAfter(a: Cursor, b: Cursor): boolean {
  return a.tx > b.tx || (a.tx === b.tx && a.seq > b.seq);
}

/**
 * Whether a client at `cursor` can catch up from the log, or must load everything again: rows before it were
 * pruned (a gap between it and the lowest row kept), or it is from another database (ahead of the sequence).
 * `lowest` is the smallest sequence number kept, `null` when the log is empty; `last` is the sequence's last value.
 */
export function canCatchUp(
  cursor: Cursor,
  lowest: bigint | null,
  last: bigint,
): boolean {
  if (cursor.seq > last) return false;
  const floor = lowest ?? last + 1n;
  return cursor.seq >= floor - 1n;
}
