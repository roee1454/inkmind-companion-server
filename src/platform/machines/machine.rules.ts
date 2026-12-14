// The engine of the booking bot's state machines (docs/bot-spec). A machine is data: for each
// state, the events it accepts and where each one leads. `transition` is the only way to move,
// so every machine is checked the same way and every (state, event) pair can be tested.

export type MachineActor = 'customer' | 'staff' | 'timer' | 'system';

/** One possible move. When a state lists several for an event, the first whose guard holds wins. */
export interface MachineMove<S extends string, F, X extends string> {
  readonly to: S;
  readonly guard?: (facts: F) => boolean;
  /** Side effects the caller runs in the same transaction or after commit, in this order. */
  readonly effects?: readonly X[];
  /** Who may send the event for this move. Omitted means anyone. */
  readonly actors?: readonly MachineActor[];
}

export interface MachineDefinition<
  S extends string,
  E extends string,
  F,
  X extends string,
> {
  readonly name: string;
  readonly states: readonly S[];
  /** States an entity can be created in. */
  readonly initial: readonly S[];
  /** States with no way out. */
  readonly final: readonly S[];
  readonly on: {
    readonly [K in S]?: {
      readonly [V in E]?: readonly MachineMove<S, F, X>[];
    };
  };
}

export type MachineRejection =
  | 'final_state'
  | 'event_not_accepted'
  | 'actor_not_allowed'
  | 'no_guard_holds';

export type MachineResult<S extends string, X extends string> =
  | { readonly ok: true; readonly from: S; readonly to: S; readonly effects: readonly X[] }
  | { readonly ok: false; readonly from: S; readonly reason: MachineRejection };

/** Checks a definition once, where it is declared, so a typo fails at startup and in tests. */
export function defineMachine<S extends string, E extends string, F, X extends string>(
  def: MachineDefinition<S, E, F, X>,
): MachineDefinition<S, E, F, X> {
  const known = new Set<string>(def.states);
  const unknown = (s: string) => !known.has(s);
  const problems: string[] = [];
  for (const s of [...def.initial, ...def.final]) if (unknown(s)) problems.push(`unknown state ${s}`);
  for (const [from, events] of Object.entries(def.on) as [S, Record<string, readonly MachineMove<S, F, X>[]>][]) {
    if (unknown(from)) problems.push(`unknown state ${from}`);
    if (def.final.includes(from)) problems.push(`final state ${from} has moves`);
    for (const [event, moves] of Object.entries(events ?? {})) {
      if (moves.length === 0) problems.push(`${from}.${event} has no moves`);
      for (const m of moves) if (unknown(m.to)) problems.push(`${from}.${event} leads to unknown state ${m.to}`);
      const open = moves.findIndex((m) => !m.guard);
      if (open !== -1 && open < moves.length - 1)
        problems.push(`${from}.${event}: a move without a guard hides the moves after it`);
    }
  }
  if (problems.length > 0) throw new Error(`machine ${def.name}: ${problems.join('; ')}`);
  return def;
}

export function transition<S extends string, E extends string, F, X extends string>(
  def: MachineDefinition<S, E, F, X>,
  from: S,
  event: E,
  facts: F,
  actor: MachineActor,
): MachineResult<S, X> {
  if (def.final.includes(from)) return { ok: false, from, reason: 'final_state' };
  const moves = def.on[from]?.[event];
  if (!moves) return { ok: false, from, reason: 'event_not_accepted' };
  const allowed = moves.filter((m) => !m.actors || m.actors.includes(actor));
  if (allowed.length === 0) return { ok: false, from, reason: 'actor_not_allowed' };
  const move = allowed.find((m) => !m.guard || m.guard(facts));
  if (!move) return { ok: false, from, reason: 'no_guard_holds' };
  return { ok: true, from, to: move.to, effects: move.effects ?? [] };
}

/** The events a state accepts, for the interpreter (what the customer can do now) and for tests. */
export function acceptedEvents<S extends string, E extends string, F, X extends string>(
  def: MachineDefinition<S, E, F, X>,
  state: S,
): E[] {
  return Object.keys(def.on[state] ?? {}) as E[];
}

/** States that no chain of moves reaches from an initial state. A non-empty result is a design bug. */
export function unreachableStates<S extends string, E extends string, F, X extends string>(
  def: MachineDefinition<S, E, F, X>,
): S[] {
  const seen = new Set<S>(def.initial);
  const queue = [...def.initial];
  while (queue.length > 0) {
    const s = queue.shift() as S;
    for (const moves of Object.values(def.on[s] ?? {}) as readonly MachineMove<S, F, X>[][])
      for (const m of moves)
        if (!seen.has(m.to)) {
          seen.add(m.to);
          queue.push(m.to);
        }
  }
  return def.states.filter((s) => !seen.has(s));
}
