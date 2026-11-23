import { BotToolsFactory } from '../../src/modules/bot/tools/bot-tools.factory.js';
import { StudioAgentConfigService } from '../../src/modules/bot/studio-agent-config.service.js';
import type { TestApp } from './test-app.js';

type ToolResult = { status: string; message: string };

/** Calls the bot's tools directly, the way a model turn would, over the real services and database. */
export function botTools(t: TestApp) {
  const factory = t.app.get(BotToolsFactory);
  const config = t.app.get(StudioAgentConfigService);

  /** One turn's tool set: the tools share the turn's live state, as in a real model turn. */
  async function turn(conversationId: string, customerId: string) {
    const conversation = await t.prisma.conversation.findUniqueOrThrow({
      where: { id: conversationId },
    });
    const tools = factory.build({
      conversationId,
      customerId,
      runtimeConfig: await config.get(),
      conversationState: conversation.state,
    });
    return async (
      toolName: string,
      args: Record<string, unknown> = {},
    ): Promise<ToolResult> => {
      const tool = tools[toolName as keyof typeof tools] as
        | {
            execute?: (input: unknown, options: unknown) => Promise<unknown>;
            inputSchema?: { parse?: (v: unknown) => unknown };
          }
        | undefined;
      if (!tool?.execute) throw new Error(`no such bot tool: ${toolName}`);
      const parsed = tool.inputSchema?.parse
        ? tool.inputSchema.parse(args)
        : args;
      return (await tool.execute(parsed, {
        toolCallId: toolName,
        messages: [],
        context: {},
      })) as ToolResult;
    };
  }

  return {
    turn,
    /** One tool call in a turn of its own. */
    async run(
      conversationId: string,
      customerId: string,
      toolName: string,
      args: Record<string, unknown> = {},
    ) {
      return (await turn(conversationId, customerId))(toolName, args);
    },
  };
}
