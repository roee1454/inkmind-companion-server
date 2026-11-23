/**
 * What the queue worker calls to let the bot answer one conversation. An abstract class (the Nest
 * way to inject an interface) implemented by the bot module, so the queue and the webhook never import
 * the AI engine and no module cycle forms: whatsapp → turns ← bot.
 */
export abstract class BotTurnRunner {
  /** Reads the conversation as it is now, lets the model answer, and sends the reply. */
  abstract run(
    conversationId: string,
    customerId: string,
    options?: { force?: boolean },
  ): Promise<void>;
  /** Stops a turn already under way (a newer inbound message makes its context stale). */
  abstract abort(conversationId: string): void;
}
