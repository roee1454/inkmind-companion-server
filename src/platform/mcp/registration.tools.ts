import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { HttpException, Logger } from '@nestjs/common';
import { ZodError, type ZodRawShape } from 'zod';
import type { McpAccess } from '../../generated/prisma/enums.js';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';

/** The member a client acts as, and how far they let it go when they connected it. */
export interface McpActor extends AuthUser {
  access: McpAccess;
}

/**
 * What a tool does; clients use it to decide when to ask the person first. `customer` is a write the customer hears
 * about on WhatsApp: it cannot be taken back.
 */
export type ToolEffect = 'read' | 'write' | 'customer' | 'destructive';

export interface ToolSpec<Shape extends ZodRawShape> {
  name: string;
  description: string;
  input: Shape;
  effect: ToolEffect;
  /** Development only, on simulated customers: an access that only reads may use it too. */
  simulation?: true;
}

/** One class per area of the studio; it registers its tools for the member the request belongs to. */
export interface McpToolSet {
  register(server: McpServer, actor: McpActor): void;
}

/** A result that is not JSON: pictures, with a line of text before each. */
export class ToolContent {
  constructor(readonly content: CallToolResult['content']) {}
}

const logger = new Logger('McpTool');

const result = (value: unknown): CallToolResult =>
  value instanceof ToolContent
    ? { content: value.content }
    : { content: [{ type: 'text', text: JSON.stringify(value ?? null) }] };

const refused = (code: string | undefined, message: string | undefined): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: JSON.stringify({ code, message }) }],
});

/** A domain error reaches the client as a tool error with its code and Hebrew message, so the model can react to it. */
function failure(error: unknown): CallToolResult {
  if (error instanceof ZodError) {
    return refused(
      'validation_failed',
      error.issues.map((i) => [i.path.join('.'), i.message].filter(Boolean).join(': ')).join('; '),
    );
  }
  if (error instanceof HttpException) {
    const body = error.getResponse();
    const { code, message } =
      typeof body === 'object' && body !== null
        ? (body as { code?: string; message?: string })
        : { code: undefined, message: String(body) };
    return refused(code, message);
  }
  throw error;
}

/**
 * Registers a tool whose arguments are validated by `input` (the same Zod schemas the REST routes use) and whose
 * result is the service's DTO as JSON. `effect` becomes the MCP annotations, and it is the one place that keeps a
 * read-only access away from everything that acts: such a tool does not exist for it.
 */
export function defineTool<Shape extends ZodRawShape>(
  server: McpServer,
  actor: McpActor,
  spec: ToolSpec<Shape>,
  handler: (args: {
    [K in keyof Shape]: Shape[K]['_zod']['output'];
  }) => Promise<unknown>,
): void {
  const acts = spec.effect !== 'read';
  if (acts && actor.access !== 'staff' && !spec.simulation) return;
  server.registerTool(
    spec.name,
    {
      description: spec.description,
      inputSchema: spec.input,
      annotations: {
        readOnlyHint: !acts,
        destructiveHint: spec.effect === 'destructive',
        idempotentHint: !acts,
        openWorldHint: spec.effect === 'customer',
      },
    },
    (async (args: never) => {
      try {
        const value = await handler(args);
        if (acts) logger.log(`tool=${spec.name} staff=${actor.id} done`);
        return result(value);
      } catch (error) {
        const answer = failure(error);
        if (acts) logger.log(`tool=${spec.name} staff=${actor.id} refused`);
        return answer;
      }
    }) as never,
  );
}
