import type { ModelMessage } from 'ai';

/** Merge consecutive messages with the same role into a single turn, joining their text
 *  content with newlines. Anthropic's API rejects adjacent same-role messages with a 400,
 *  so this is a hard requirement whenever the customer sends multiple messages in a burst
 *  or when a staff member sends several messages in a row. */
export function coalesceHistory(messages: ModelMessage[]): ModelMessage[] {
  if (messages.length === 0) return messages;
  const result: ModelMessage[] = [];
  for (const msg of messages) {
    const prev = result[result.length - 1];
    if (prev && prev.role === msg.role) {
      const prevTexts = (prev.content as Array<{ type: 'text'; text: string }>)
        .filter((p) => p.type === 'text')
        .map((p) => p.text);
      const newTexts = Array.isArray(msg.content)
        ? (msg.content as Array<{ type: 'text'; text: string }>)
            .filter((p) => p.type === 'text')
            .map((p) => p.text)
        : [String(msg.content)];
      prev.content = [
        { type: 'text', text: [...prevTexts, ...newTexts].join('\n') },
      ];
    } else {
      if (msg.role === 'user') {
        result.push({
          role: 'user',
          content: Array.isArray(msg.content)
            ? (msg.content as Array<{ type: 'text'; text: string }>)
            : [{ type: 'text', text: String(msg.content) }],
        });
      } else if (msg.role === 'assistant') {
        result.push({
          role: 'assistant',
          content: Array.isArray(msg.content)
            ? (msg.content as Array<{ type: 'text'; text: string }>)
            : [{ type: 'text', text: String(msg.content) }],
        });
      } else {
        result.push(msg);
      }
    }
  }
  return result;
}
