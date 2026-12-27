import { describe, expect, it } from 'vitest';
import { parseWebhookPayload } from './webhook-parser.js';
import { isWhatsAppUserId, recipientOf } from './whatsapp.client.js';

const BSUID = 'US.13491208655302741918';
const wrap = (value: Record<string, unknown>, field = 'messages') => ({
  entry: [{ id: 'WABA', changes: [{ field, value: { metadata: { phone_number_id: 'PN1' }, ...value } }] }],
});
const one = (m: Record<string, unknown>, contacts: unknown[] = [{ profile: { name: 'Jane' }, wa_id: '972501234567' }]) =>
  parseWebhookPayload(wrap({ contacts, messages: [{ from: '972501234567', id: 'wamid.1', timestamp: '1', ...m }] }));

describe('parseWebhookPayload: platform cases (BC-076..BC-078)', () => {
  it('keeps a message from a user known only by a BSUID, with the business number it came to', () => {
    const [event] = parseWebhookPayload(
      wrap({ contacts: [{ profile: { username: 'jane.ink' }, user_id: BSUID }], messages: [{ from_user_id: BSUID, id: 'wamid.1', timestamp: '1', type: 'text', text: { body: 'היי' } }] }),
    );
    expect(event).toMatchObject({ kind: 'message', from: null, userId: BSUID, senderName: 'jane.ink', phoneNumberId: 'PN1' });
  });

  it('marks what our types do not cover, so the bot never reads the label as words', () => {
    expect(one({ type: 'unsupported', unsupported: { type: 'edit' } })[0]).toMatchObject({ message: { type: 'text', platformKind: 'edit' } });
    expect(one({ type: 'unsupported', unsupported: { type: 'poll_creation' } })[0]).toMatchObject({ message: { body: '[סקר]', platformKind: 'poll_creation' } });
    expect(one({ type: 'unsupported', unsupported: { type: 'album' } })[0]).toMatchObject({ message: { type: 'text', platformKind: 'album' } });
    expect(one({ type: 'album' })[0]).toMatchObject({ message: { type: 'text', platformKind: 'album' } });
    expect(one({ type: 'order' })[0]).toMatchObject({ message: { type: 'text', platformKind: 'order' } });
    expect(one({ type: 'interactive', interactive: { type: 'nfm_reply', nfm_reply: {} } })[0]).toMatchObject({ message: { platformKind: 'nfm_reply' } });
    expect(one({ type: 'audio', audio: { id: 'm1', voice: false } })[0]).toMatchObject({ message: { type: 'audio', platformKind: 'audio_file' } });
    expect(one({ type: 'audio', audio: { id: 'm1', voice: true } })[0]).toMatchObject({ message: { platformKind: null } });
  });

  it('marks a forwarded message and keeps the phone of a shared contact', () => {
    expect(one({ type: 'text', text: { body: 'x' }, context: { forwarded: true } })[0]).toMatchObject({ message: { forwarded: true } });
    expect(one({ type: 'contacts', contacts: [{ name: { formatted_name: 'Dana' }, phones: [{ phone: '+972 50-111-2222' }] }] })[0]).toMatchObject({
      message: { body: 'כרטיס איש קשר: Dana +972 50-111-2222' },
    });
  });

  it('turns a number change and a BSUID change into identity events', () => {
    expect(one({ type: 'system', system: { type: 'user_changed_number', wa_id: '972509999999' } })).toEqual([
      { kind: 'identity', phoneNumberId: 'PN1', wamid: 'wamid.1', change: 'number', previous: '972501234567', next: '972509999999' },
    ]);
    expect(one({ type: 'system', from_user_id: BSUID, system: { type: 'user_changed_user_id', user_id: 'US.2' } })[0]).toMatchObject({ change: 'user_id', previous: BSUID, next: 'US.2' });
  });

  it('reads the studio phone app’s echoes and the account changes', () => {
    expect(parseWebhookPayload(wrap({ message_echoes: [{ from: '1', to: '972501234567', id: 'wamid.e', timestamp: '2', type: 'image', image: { id: 'm', caption: 'סקיצה' } }] }, 'smb_message_echoes'))).toEqual([
      { kind: 'echo', phoneNumberId: 'PN1', wamid: 'wamid.e', to: '972501234567', timestamp: '2', type: 'image', body: 'סקיצה', reactsToWamid: null },
    ]);
    // BC-198: an emoji given in the phone app names the message it is on.
    expect(parseWebhookPayload(wrap({ message_echoes: [{ from: '1', to: '972501234567', id: 'wamid.r', timestamp: '3', type: 'reaction', reaction: { message_id: 'wamid.e', emoji: '🖤' } }] }, 'smb_message_echoes'))[0]).toMatchObject({
      kind: 'echo',
      type: 'reaction',
      body: '🖤',
      reactsToWamid: 'wamid.e',
    });
    expect(parseWebhookPayload(wrap({ event: 'PAUSED', message_template_name: 'hold_reminder', reason: 'LOW_QUALITY' }, 'message_template_status_update'))[0]).toMatchObject({
      kind: 'account',
      field: 'message_template_status_update',
      event: 'PAUSED',
      details: { message_template_name: 'hold_reminder', reason: 'LOW_QUALITY' },
    });
  });

  it('keeps a status addressed to a BSUID', () => {
    expect(parseWebhookPayload(wrap({ statuses: [{ id: 'wamid.s', status: 'failed', recipient_user_id: BSUID }] }))[0]).toMatchObject({ kind: 'status', recipientId: BSUID });
  });
});

describe('recipientOf (BC-076)', () => {
  it('sends to a BSUID as `recipient` and to a number as `to`', () => {
    expect(isWhatsAppUserId(BSUID)).toBe(true);
    expect(isWhatsAppUserId('+972501234567')).toBe(false);
    expect(recipientOf(BSUID)).toEqual({ recipient: BSUID });
    expect(recipientOf('+972501234567')).toEqual({ to: '972501234567' });
  });
});
