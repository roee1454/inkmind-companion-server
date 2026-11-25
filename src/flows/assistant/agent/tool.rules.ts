import type { Tool } from 'ai';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import type { McpActionDiff } from '../assistant.rules.js';

export interface AssistantProposal {
  toolName: string;
  args: Record<string, unknown>;
  diff: McpActionDiff;
}

export interface AssistantToolContext {
  /** The staff member the assistant works for; they approve what it proposes. */
  actor: AuthUser;
  /**
   * Write tools never mutate: they push a proposal here, and the agent turns each entry into a
   * `pending` action after the model finishes its turn. This is the single chokepoint that makes
   * "no write tool executes on the first call" true by construction.
   */
  proposals: AssistantProposal[];
}

/** One tool server: the tools it offers the model and, for writes, the mutation run on approval. */
export interface AssistantToolSet {
  /** Names of the write tools this set can commit (they may exist only as a commit, see the waitlist). */
  readonly writeTools: ReadonlySet<string>;
  build(ctx: AssistantToolContext): Record<string, Tool>;
  /** The only place a write tool mutates; reached only from the approval flow. */
  commit(
    toolName: string,
    args: Record<string, unknown>,
    actor: AuthUser,
  ): Promise<string>;
}

/** The inclusive local-day window of two `YYYY-MM-DD` dates, or nothing when either is missing. */
export function dayRange(fromDate?: string, toDate?: string) {
  return fromDate && toDate
    ? {
        gte: new Date(`${fromDate}T00:00:00`),
        lte: new Date(`${toDate}T23:59:59`),
      }
    : undefined;
}

/** A typed phone number matches however it is written: "050-111", "+972 50 111", "0501110002". */
export function phoneMatches(phone: string, query: string): boolean {
  const wanted = query.replace(/\D/g, '').replace(/^(972|0+)/, '');
  return wanted.length >= 3 && phone.replace(/\D/g, '').includes(wanted);
}
