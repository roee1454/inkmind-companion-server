import { rankItem } from '@tanstack/match-sorter-utils';
import { tool } from 'ai';
import type { Tool } from 'ai';
import type { z } from 'zod';
import type { McpActionDiff } from './assistant.rules.js';
import type { AssistantToolContext } from './assistant-tool.rules.js';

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
