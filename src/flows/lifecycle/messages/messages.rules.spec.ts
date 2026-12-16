import { describe, expect, it } from 'vitest';
import { consultationFollowupMessage } from './messages.rules.js';

describe('lifecycle messages and their templates', () => {
  it('follows up after a consultation in the bot voice, naming the artist when known', () => {
    const message = consultationFollowupMessage({
      name: 'דנה',
      artistName: 'נועה',
    });
    expect(message.body).toContain('איך היה בפגישת הייעוץ עם נועה?');
    expect(message.body).toContain('אפשר לכתוב לי כאן');
    expect(message.body).not.toContain('נשמח');
    expect(
      consultationFollowupMessage({ name: 'דנה', artistName: null })
        .templateName,
    ).toBe('consultation_followup');
  });
});
