import { describe, expect, it } from 'vitest';
import { consultationFollowupMessage } from './messages.rules.js';

describe('lifecycle messages and their templates', () => {
  it('follows up after a consultation in the bot voice, naming the artist when known', () => {
    const message = consultationFollowupMessage({
      name: 'דנה',
      artistName: 'נועה',
      language: 'he',
    });
    expect(message.body).toContain('איך היה בפגישת הייעוץ עם נועה?');
    expect(message.body).toContain('אפשר לכתוב לי כאן');
    expect(message.body).not.toContain('נשמח');
    expect(
      consultationFollowupMessage({ name: 'דנה', artistName: null, language: 'he' })
        .templateName,
    ).toBe('consultation_followup');
  });

  it('writes to an English conversation in English, text and template', () => {
    const message = consultationFollowupMessage({ name: null, artistName: 'Noa', language: 'en' });
    expect(message.body).toBe("Hi ✨ How was the consultation with Noa?\nIf you'd like to book the tattoo, write to me here and I'll find a time 🖤");
    expect(message.language).toBe('en');
    expect(message.templateComponents).toEqual([{ type: 'body', parameters: [{ type: 'text', text: 'there' }] }]);
  });
});
