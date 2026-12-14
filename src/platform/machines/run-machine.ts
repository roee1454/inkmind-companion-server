import type { Prisma } from '../../generated/prisma/client.js';
import type { StateEntity } from '../../generated/prisma/enums.js';
import { recordTransition } from '../history/history.js';
import type { Tx } from '../prisma/prisma.service.js';
import { type MachineActor, type MachineDefinition, type MachineResult, transition } from './machine.rules.js';

/** Another writer moved the row between the read and the write; the transaction rolls back and the caller may retry. */
export class MachineConflictError extends Error {
  constructor(entity: StateEntity, id: string) {
    super(`${entity} ${id} changed while a machine event ran`);
  }
}

export interface RunMachineInput<S extends string, E extends string, F, X extends string> {
  def: MachineDefinition<S, E, F, X>;
  entity: StateEntity;
  row: { readonly id: string; readonly state: S; readonly version: number };
  event: E;
  facts: F;
  actor: MachineActor;
  /** Who, when a person: a staff id. */
  actorId?: string;
  /**
   * Writes the owner's own row (one writer per table): the new state and whatever data the event carries,
   * only where `version` still equals `expectedVersion`. Returns false when no row matched.
   */
  write: (to: S, expectedVersion: number, effects: readonly X[]) => Promise<boolean>;
}

/**
 * Runs one event inside the caller's transaction: the move, the owner's compare-and-set write, and a
 * `state_transitions` row. A refused event writes nothing but its REJECTED row, so a stale timer or a
 * customer asking for something the state does not allow leaves a trace instead of an exception.
 */
export async function runMachine<S extends string, E extends string, F, X extends string>(
  tx: Tx,
  input: RunMachineInput<S, E, F, X>,
): Promise<MachineResult<S, X>> {
  const { def, entity, row, event, facts, actor, actorId } = input;
  const result = transition(def, row.state, event, facts, actor);
  const who = actorId ? `${actor}:${actorId}` : actor;
  if (!result.ok) {
    await recordTransition(tx, {
      entity,
      entityId: row.id,
      from: row.state,
      to: row.state,
      outcome: 'REJECTED',
      event,
      actor: who,
      reason: result.reason,
    });
    return result;
  }
  if (!(await input.write(result.to, row.version, result.effects))) throw new MachineConflictError(entity, row.id);
  await recordTransition(tx, {
    entity,
    entityId: row.id,
    from: row.state,
    to: result.to,
    event,
    actor: who,
    reason: null,
    ...(result.effects.length > 0 ? { meta: { effects: [...result.effects] } as Prisma.InputJsonValue } : {}),
  });
  return result;
}

/** The version a write sets: a move to another state bumps it, a move that stays (a reminder) does not. */
export function nextVersion(from: string, to: string): { increment: number } | undefined {
  return from === to ? undefined : { increment: 1 };
}
