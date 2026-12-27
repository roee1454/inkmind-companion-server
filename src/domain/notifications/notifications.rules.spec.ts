import { notificationSelectorSchema } from './notifications.dto.js';
import {
  conversationIdOf,
  conversationLink,
  MAX_PUSH_BODY,
  whatsAppPushBody,
} from './notifications.rules.js';

describe('notification links and titles', () => {
  it('links to the conversation route of the app', () => {
    expect(conversationLink('abc')).toBe('/conversations/abc');
  });

  it('reads the conversation back from its link, and from no other route', () => {
    expect(conversationIdOf(conversationLink('abc'))).toBe('abc');
    for (const link of ['/conversations', '/calendar', '/conversations/abc/files'])
      expect(conversationIdOf(link)).toBeNull();
  });

  it('puts the sender before the message in a WhatsApp push', () => {
    expect(whatsAppPushBody('נועה', 'היי\nמה נשמע')).toBe(
      '\u200Fנועה: היי מה נשמע',
    );
  });

  it('cuts a long message without splitting an emoji', () => {
    const body = whatsAppPushBody('a', '🖤'.repeat(MAX_PUSH_BODY));
    expect(body.length).toBeLessThanOrEqual(MAX_PUSH_BODY);
    expect(body.endsWith('🖤…')).toBe(true);
    expect(Buffer.byteLength(body)).toBeLessThan(3100);
  });
});

describe('notificationSelectorSchema', () => {
  it.each([{ ids: ['a', 'b'] }, { kind: 'whatsapp_message' }, { all: true }])(
    'accepts exactly one selector: %j',
    (body) => {
      expect(notificationSelectorSchema.safeParse(body).success).toBe(true);
    },
  );

  it.each([
    {},
    { ids: ['a'], kind: 'system' },
    { ids: ['a'], all: true },
    { kind: 'system', all: true },
    { ids: [] },
    { all: false },
    { kind: 'other' },
  ])(
    'rejects %j, so an empty or ambiguous body can never touch everything',
    (body) => {
      expect(notificationSelectorSchema.safeParse(body).success).toBe(false);
    },
  );

  it('caps a list of ids at 500', () => {
    expect(
      notificationSelectorSchema.safeParse({
        ids: Array.from({ length: 500 }, (_, i) => String(i)),
      }).success,
    ).toBe(true);
    expect(
      notificationSelectorSchema.safeParse({
        ids: Array.from({ length: 501 }, (_, i) => String(i)),
      }).success,
    ).toBe(false);
  });
});
