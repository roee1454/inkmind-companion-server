import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { HttpException } from '@nestjs/common';
import type { ZodRawShape } from 'zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';

/** What a tool does to the studio's data; clients use it to decide when to ask the person first. */
export type ToolEffect = 'read' | 'write' | 'destructive';

export interface ToolSpec<Shape extends ZodRawShape> {
  name: string;
  description: string;
  input: Shape;
  effect: ToolEffect;
}

/** One class per area of the studio; it registers its tools for the member the request belongs to. */
export interface McpToolSet {
  register(server: McpServer, actor: AuthUser): void;
}

const json = (value: unknown): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value ?? null) }],
});

/** A domain error reaches the client as a tool error with its code and Hebrew message, so the model can react to it. */
function failure(error: unknown): CallToolResult {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    const { code, message } =
      typeof body === 'object' && body !== null
        ? (body as { code?: string; message?: string })
        : { code: undefined, message: String(body) };
    return {
      isError: true,
      content: [{ type: 'text', text: JSON.stringify({ code, message }) }],
    };
  }
  throw error;
}

/**
 * Registers a tool whose arguments are validated by `input` (the same Zod schemas the REST routes use) and whose
 * result is the service's DTO as JSON. `effect` becomes the MCP annotations.
 */
export function defineTool<Shape extends ZodRawShape>(
  server: McpServer,
  spec: ToolSpec<Shape>,
  handler: (args: {
    [K in keyof Shape]: Shape[K]['_zod']['output'];
  }) => Promise<unknown>,
): void {
  server.registerTool(
    spec.name,
    {
      description: spec.description,
      inputSchema: spec.input,
      annotations: {
        readOnlyHint: spec.effect === 'read',
        destructiveHint: spec.effect === 'destructive',
        idempotentHint: spec.effect === 'read',
        openWorldHint: false,
      },
    },
    (async (args: never) => {
      try {
        return json(await handler(args));
      } catch (error) {
        return failure(error);
      }
    }) as never,
  );
}
