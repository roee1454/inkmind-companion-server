import type { Prisma } from '../../generated/prisma/client.js';
import type { StateEntity } from '../../generated/prisma/enums.js';
import type { Tx } from '../prisma/prisma.service.js';

export interface TransitionEntry {
  entity: StateEntity;
  entityId: string;
  from: string | null;
  to: string;
  actor: string | null;
  reason: string | null;
  /** The machine event that caused it (docs/bot-spec machines). */
  event?: string;
  /** Rows of a refused move are written outside the failing transaction. */
  outcome?: 'APPLIED' | 'REJECTED';
  meta?: Prisma.InputJsonValue;
}

/** The only writer of `state_transitions`. Pass the caller's transaction so the row commits with the change. */
export function recordTransition(tx: Tx, entry: TransitionEntry) {
  const { meta, ...columns } = entry;
  return tx.stateTransition.create({
    data: { ...columns, ...(meta === undefined ? {} : { meta }) },
  });
}

export interface DeletionEntry {
  targetCollection: string;
  targetId: string;
  label: string | null;
  actorId: string;
  impact?: Prisma.InputJsonValue;
}

/** The only writer of `deletion_log`: who deleted what, in the delete's own transaction. */
export function recordDeletion(tx: Tx, entry: DeletionEntry) {
  return tx.deletionLog.create({ data: entry });
}
