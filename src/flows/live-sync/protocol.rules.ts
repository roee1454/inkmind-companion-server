import { z } from 'zod';

/**
 * The live stream's frames (BC-066), JSON over one WebSocket at `/v1/stream`. Documented for the apps in
 * docs/live-stream.md; this file is the source of truth.
 */

/** What a client sends. `hello` comes first; `auth` hands over a refreshed access token. */
export const clientFrameSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('hello'),
    token: z.string().min(1),
    cursor: z.string().max(64).optional(),
  }),
  z.object({ type: z.literal('auth'), token: z.string().min(1) }),
  z.object({ type: z.literal('pong') }),
]);
export type ClientFrame = z.infer<typeof clientFrameSchema>;

/** One entity as it is now (`data`), or that it is gone. Without `data`, the app loads that entity itself. */
export interface LiveChange {
  entity: string;
  id: string;
  op: 'upsert' | 'delete';
  /** The same JSON as the REST route that reads it, for the entities the stream carries whole. */
  data?: unknown;
  /** For a message: the conversation it belongs to. */
  conversationId?: string;
}

export type ServerFrame =
  /** Load everything again, then go on from `cursor`. */
  | { type: 'reset'; cursor: string }
  | { type: 'changes'; cursor: string; changes: LiveChange[]; sentAt: string }
  /** The catch-up after `hello` is done; what follows is live. */
  | { type: 'live'; cursor: string }
  | { type: 'ping'; at: string };

/** Close codes besides the standard ones. */
export const CLOSE = {
  /** No valid token (missing, expired without a refresh, staff deactivated): sign in or refresh, then reconnect. */
  unauthorized: 4401,
  /** A frame the server cannot read. */
  badFrame: 4400,
} as const;

export function parseClientFrame(raw: string): ClientFrame | null {
  try {
    const parsed = clientFrameSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The last write of each entity wins: a row written five times in a burst is sent once, as it is now. */
export function latestPerEntity<
  T extends { entity: string; entityId: string; op: 'upsert' | 'delete' },
>(rows: T[]): T[] {
  const last = new Map<string, T>();
  for (const r of rows) {
    const key = `${r.entity}:${r.entityId}`;
    last.delete(key);
    last.set(key, r);
  }
  return [...last.values()];
}
