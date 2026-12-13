import { BotToolsService } from '../../src/flows/bot/generation/tools.service.js';
import { StudioAgentConfigService } from '../../src/flows/bot/config/config.service.js';
import type { TestApp } from './test-app.js';

/** Calls one of the bot's tools directly, the way a model turn would, over the real services and database. */
export function botTools(t: TestApp) {
  const factory = t.app.get(BotToolsService);
  const config = t.app.get(StudioAgentConfigService);
  return {
    async run(
      conversationId: string,
      customerId: string,
      toolName: string,
      args: Record<string, unknown> = {},
    ) {
      const conversation = await t.prisma.conversation.findUniqueOrThrow({
        where: { id: conversationId },
      });
      const tools = factory.build({
        conversationId,
        customerId,
        customerLanguage: 'he',
        runtimeConfig: await config.get(),
        conversationState: conversation.state,
        conversationStatus: conversation.status,
        staffCallReason: conversation.staffCallReason,
      });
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
      })) as { status: string; message: string };
    },
  };
}
