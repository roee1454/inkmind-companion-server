import type { ToolFactoryContext } from './tool-context.js';

/**
 * Sends a deterministic template message straight to WhatsApp and stores it, marking
 * `ctx.didSendMessage` so the turn completes without redundant model text.
 */
export async function sendDeterministicMessage(
  ctx: ToolFactoryContext,
  text: string,
): Promise<{ sent: boolean; text: string }> {
  const { waClient, customerPhone } = ctx;
  if (!waClient || !customerPhone) return { sent: false, text };
  try {
    const { wamid } = await waClient.sendText({
      to: customerPhone,
      body: text,
    });
    ctx.didSendMessage = true;
    await ctx.services.messages.record({
      conversationId: ctx.conversationId,
      whatsappMessageId: wamid,
      direction: 'outbound',
      senderType: 'ai_bot',
      type: 'text',
      body: text,
      status: 'sent',
      seen: true,
      timestamp: new Date(),
    });
    return { sent: true, text };
  } catch (error) {
    console.error(
      '[sendDeterministicMessage] Failed to send template text:',
      error,
    );
    return { sent: false, text };
  }
}
