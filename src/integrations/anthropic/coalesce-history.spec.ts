import { describe, expect, it } from 'vitest';
import type { ModelMessage } from 'ai';
import { coalesceHistory } from './coalesce-history.js';

describe('coalesceHistory (Consecutive same-role message merger)', () => {
  it('coalesces consecutive user messages into a single user turn joined by newline', () => {
    const input: ModelMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'היי' }] },
      { role: 'user', content: [{ type: 'text', text: 'אני רוצה קעקוע' }] },
      { role: 'user', content: [{ type: 'text', text: 'בסגנון פיין ליין' }] },
    ];

    const result = coalesceHistory(input);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'היי\nאני רוצה קעקוע\nבסגנון פיין ליין' },
      ],
    });
  });

  it('coalesces consecutive assistant messages into a single assistant turn', () => {
    const input: ModelMessage[] = [
      { role: 'assistant', content: [{ type: 'text', text: 'שלום!' }] },
      {
        role: 'assistant',
        content: [{ type: 'text', text: 'איך אפשר לעזור?' }],
      },
    ];

    const result = coalesceHistory(input);
    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      role: 'assistant',
      content: [{ type: 'text', text: 'שלום!\nאיך אפשר לעזור?' }],
    });
  });

  it('maintains strict alternation when roles alternate', () => {
    const input: ModelMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'היי' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'שלום!' }] },
      { role: 'user', content: [{ type: 'text', text: 'יש מקום מחר?' }] },
    ];

    const result = coalesceHistory(input);
    expect(result).toHaveLength(3);
    expect(result).toEqual(input);
  });
});
