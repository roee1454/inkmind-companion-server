import { Logger } from '@nestjs/common';
import type { ToolFactoryContext } from './tool-context.js';

const logger = new Logger('deterministic-send');

/**
 * Sends a deterministic template message to the customer, marking `ctx.didSendMessage` so the turn
 * completes without redundant model text.
 */
export async function sendDeterministicMessage(
  ctx: ToolFactoryContext,
  text: string,
): Promise<{ sent: boolean; text: string }> {
  try {
    await ctx.services.messaging.send(
      { conversationId: ctx.conversationId },
      { type: 'text', body: text },
      { senderType: 'ai_bot' },
    );
    ctx.didSendMessage = true;
    return { sent: true, text };
  } catch (error) {
    logger.warn(`deterministic message not sent: ${String(error)}`);
    return { sent: false, text };
  }
}
