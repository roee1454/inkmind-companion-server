import { describe, expect, it } from 'vitest';
import { studioBase, systemWithBase } from './base.rules.js';

describe('the base every model call gets', () => {
  const now = new Date(2026, 11, 23, 15, 18);

  it('says today and the language of the conversation', () => {
    expect(studioBase(now, 'he')).toBe('<studio>\nהיום: יום רביעי 23.12.2026\nשפת השיחה עם הלקוח: עברית\n</studio>');
    expect(studioBase(now, 'en')).toContain('אנגלית');
  });

  it('follows the instructions, which alone are cached', () => {
    const [instructions, base] = systemWithBase('PROMPT', studioBase(now, 'he'));
    expect(instructions).toMatchObject({ content: 'PROMPT', providerOptions: { anthropic: { cacheControl: { ttl: '1h' } } } });
    expect(base).not.toHaveProperty('providerOptions');
  });
});
