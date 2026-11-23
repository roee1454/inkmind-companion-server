/** Who changed something, as recorded in `state_transitions`. */
export type StatusActor = 'customer' | 'staff' | 'bot' | 'system';

export interface Attribution {
  actor: StatusActor;
  /** Free-text reason, at most 200 characters. */
  reason: string;
}

export const attribution = (
  actor: StatusActor,
  reason: string,
): Attribution => ({
  actor,
  reason: reason.slice(0, 200),
});
