import { notificationSelectorSchema } from './notifications.dto.js';
import { conversationLink, whatsAppPushTitle } from './notifications.rules.js';

describe('notification links and titles', () => {
  it('links to the conversation route of the app', () => {
    expect(conversationLink('abc')).toBe('/conversations/abc');
  });

  it('titles a WhatsApp push with the sender, as before', () => {
    expect(whatsAppPushTitle('נועה')).toBe('הודעה חדשה: נועה');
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
