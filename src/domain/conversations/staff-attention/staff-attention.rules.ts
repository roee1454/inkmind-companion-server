/** The bot's explanation for the current staff call; the one stored for an earlier call is not shown. */
export function staffCallDetailsOf(conversation: { staffCallReason?: string | null; staffCallContext?: unknown }): string | null {
  const context = conversation.staffCallContext;
  if (!context || typeof context !== 'object') return null;
  const { reason, details } = context as { reason?: unknown; details?: unknown };
  if (reason !== conversation.staffCallReason) return null;
  return typeof details === 'string' && details.trim() ? details : null;
}
