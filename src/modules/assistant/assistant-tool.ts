import { rankItem } from '@tanstack/match-sorter-utils';
import { tool } from 'ai';
import type { Tool } from 'ai';
import type { z } from 'zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import type { McpActionDiff } from './assistant.types.js';

/**
 * Ranks items by fuzzy name match (tolerant of typos and partial input, unlike a plain substring
 * check) and returns them best match first, so a name search resolves the closest result instead of
 * nothing on a minor misspelling. An empty query keeps the original order.
 */
export function fuzzySearchByName<T>(
  items: T[],
  query: string,
  getName: (item: T) => string,
): T[] {
  const q = query.trim();
  if (!q) return items;
  return items
    .map((item) => ({ item, rank: rankItem(getName(item) || '', q).rank }))
    .filter(({ rank }) => rank > 0)
    .sort((a, b) => b.rank - a.rank)
    .map(({ item }) => item);
}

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

/** What a tool says when it fails on purpose: its own Hebrew message (a domainError's too) reaches the model and the person. */
function toolErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** Read tools execute immediately and never touch `ctx.proposals`. */
export function readTool<T extends z.ZodType>(
  description: string,
  inputSchema: T,
  execute: (input: z.infer<T>) => Promise<unknown>,
): Tool {
  return tool({
    description,
    inputSchema,
    execute: async (input) => {
      try {
        return await execute(input as z.infer<T>);
      } catch (error) {
        return {
          status: 'error',
          message: toolErrorMessage(error, 'שגיאה בגישה לנתוני הסטודיו.'),
        };
      }
    },
  });
}

/**
 * Write tools: `computeDiff` only previews the change (it must not mutate) and returns a
 * human-readable diff. The mutation lives in the tool set's `commit`, called only after approval.
 */
export function writeTool<T extends z.ZodType>(
  ctx: AssistantToolContext,
  toolName: string,
  description: string,
  inputSchema: T,
  computeDiff: (input: z.infer<T>) => Promise<McpActionDiff>,
): Tool {
  return tool({
    description,
    inputSchema,
    execute: async (input) => {
      try {
        const diff = await computeDiff(input as z.infer<T>);
        ctx.proposals.push({
          toolName,
          args: input as Record<string, unknown>,
          diff,
        });
        return {
          status: 'pending_approval',
          message: `הפעולה "${diff.summary}" הוצגה לבעלים לאישור. אל תניחו שהיא כבר בוצעה — היא תתבצע רק אם וכאשר הבעלים ילחץ/תלחץ "אשר ובצע".`,
        };
      } catch (error) {
        return {
          status: 'error',
          message: toolErrorMessage(error, 'שגיאה בהכנת הפעולה להצגה.'),
        };
      }
    },
  });
}
