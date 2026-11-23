/**
 * Quiet time after a customer's last message before the bot answers, so a burst (several lines, a few
 * photos) is read as one message and the bot never replies before it has seen the whole conversation.
 */
export const INBOUND_MESSAGE_DEBOUNCE_MS = 10_000;
