import { describe, expect, it } from 'vitest';
import { deliveryFor, EDIT_UNSEEN, isAcknowledgement, lineText, pendingCustomerText, QUOTED_MARK, quotedLine, readableBody, UNREADABLE_MESSAGE, unreadableReply, windowClosesFirst, windowHandoff, holdAckDue, saidAtOf } from './inbound.rules.js';

const m = (id: string, direction: 'inbound' | 'outbound', body: string | null, type = 'text') => ({ id, direction, type, body });

describe('pendingCustomerText (X3)', () => {
  it('reads the customer messages after the last bot message as one', () => {
    expect(pendingCustomerText([m('1', 'inbound', 'היי'), m('2', 'outbound', 'שלום'), m('3', 'inbound', 'רוצה לקבוע'), m('4', 'inbound', 'ייעוץ')])).toMatchObject({
      text: 'רוצה לקבוע\nייעוץ',
      lastId: '4',
      mediaIds: [],
    });
  });
  it('has nothing to read when the bot spoke last; a file alone is passed on', () => {
    expect(pendingCustomerText([m('1', 'inbound', 'היי'), m('2', 'outbound', 'שלום')])).toBeNull();
    expect(pendingCustomerText([m('1', 'inbound', null, 'image')])).toMatchObject({ text: '', lastId: '1', mediaIds: ['1'], unheard: 0 });
  });
  it('B-15: a message that came in while the turn ran is still waiting, though the bot answered after it', () => {
    const bot = { ...m('3', 'outbound', 'שלום'), senderType: 'ai_bot' };
    expect(pendingCustomerText([m('1', 'inbound', 'היי'), m('2', 'inbound', 'רוצה קעקוע'), bot], '1')).toMatchObject({ text: 'רוצה קעקוע', ids: ['2'] });
    expect(pendingCustomerText([m('1', 'inbound', 'היי'), bot], '1')).toBeNull();
  });
  it('a staff message answers what is before it', () => {
    const staff = { ...m('2', 'outbound', 'כאן דנה'), senderType: 'staff' };
    expect(pendingCustomerText([m('0', 'inbound', 'א'), m('1', 'inbound', 'היי'), staff], '0')).toBeNull();
  });
});

describe('deliveryFor', () => {
  it('sends at free, drafts at supervised, and stays silent when staff, paused, blocked or off', () => {
    expect(deliveryFor('bot', 'free')).toBe('send');
    expect(deliveryFor('bot', 'supervised')).toBe('draft');
    expect(deliveryFor('bot', 'off')).toBe('none');
    expect(deliveryFor('staff', 'free')).toBe('none');
    expect(deliveryFor('paused', 'free')).toBe('none');
  });

  it('B-01, B-94: a voice note is read by its transcript, an unheard one still waits, a reaction is never read', () => {
    expect(pendingCustomerText([m('1', 'outbound', 'מתי נוח?'), m('2', 'inbound', 'ראשון בבוקר', 'audio')])).toMatchObject({ text: '[הודעה קולית] ראשון בבוקר' });
    expect(pendingCustomerText([m('1', 'outbound', 'מתי נוח?'), m('2', 'inbound', '', 'audio')])).toMatchObject({ text: '', unheard: 1 });
    expect(pendingCustomerText([m('1', 'outbound', 'מתאים?'), m('2', 'inbound', '👍', 'reaction')])).toBeNull();
  });
});

describe('readableBody (BC-070)', () => {
  it('reads a voice note as its transcript, never its empty body', () => {
    expect(readableBody({ type: 'audio', body: '', transcript: 'אפשר מחר?' })).toBe('אפשר מחר?');
    expect(readableBody({ type: 'audio', body: '', transcript: null })).toBeNull();
  });

  it('reads every other message as its body', () => {
    expect(readableBody({ type: 'text', body: 'שלום', transcript: null })).toBe('שלום');
  });
});

describe('lineText', () => {
  it('shows a picture or file in the conversation, with its caption', () => {
    expect(lineText({ type: 'image', body: null })).toBe('[תמונה]');
    expect(lineText({ type: 'image', body: ' כמו זה ' })).toBe('[תמונה] כמו זה');
    expect(lineText({ type: 'text', body: 'היי' })).toBe('היי');
    expect(lineText({ type: 'text', body: null })).toBe('');
  });
});

describe('isAcknowledgement', () => {
  it('treats reactions, emoji only and plain thanks as not changing the answer', () => {
    expect(isAcknowledgement({ type: 'reaction', body: '👍' })).toBe(true);
    expect(isAcknowledgement({ type: 'text', body: '👍' })).toBe(true);
    expect(isAcknowledgement({ type: 'text', body: '🙏🙏' })).toBe(true);
    expect(isAcknowledgement({ type: 'text', body: 'תודה!' })).toBe(true);
    expect(isAcknowledgement({ type: 'text', body: 'תודה רבה 🖤' })).toBe(true);
    expect(isAcknowledgement({ type: 'text', body: 'Thanks' })).toBe(true);
  });

  it('does not treat a correction, an answer, a voice note or a file as one', () => {
    expect(isAcknowledgement({ type: 'text', body: 'לא, התכוונתי ליום שלישי' })).toBe(false);
    expect(isAcknowledgement({ type: 'text', body: 'בסדר' })).toBe(false);
    expect(isAcknowledgement({ type: 'text', body: 'תודה, אבל אפשר ביום שלישי?' })).toBe(false);
    expect(isAcknowledgement({ type: 'audio', body: '' })).toBe(false);
    expect(isAcknowledgement({ type: 'image', body: null })).toBe(false);
  });
});

describe('platform cases (BC-077, BC-078)', () => {
  const kind = (id: string, platformKind: string, type = 'text') => ({ ...m(id, 'inbound', '[label]', type), platformKind });
  it('never reads what WhatsApp does not show as the customer’s words', () => {
    expect(pendingCustomerText([m('1', 'outbound', 'מתי?'), kind('2', 'edit')])).toMatchObject({ text: '', unreadable: ['edit'] });
    expect(pendingCustomerText([m('1', 'outbound', 'מתי?'), kind('2', 'edit'), m('3', 'inbound', 'ראשון')])).toMatchObject({ text: 'ראשון', unreadable: ['edit'] });
    expect(pendingCustomerText([m('1', 'outbound', 'מתי?'), kind('2', 'audio_file', 'audio')])).toMatchObject({ unheard: 0, unreadable: ['audio_file'] });
    expect(lineText(kind('2', 'poll_creation'))).toBe('');
    expect(unreadableReply(['poll_creation', 'edit'])).toBe(EDIT_UNSEEN);
    expect(unreadableReply(['poll_creation'])).toBe(UNREADABLE_MESSAGE);
  });
  it('reads a sticker as one, marks a forward, and drops reactions from the history', () => {
    expect(pendingCustomerText([m('1', 'inbound', '', 'sticker')])).toMatchObject({ text: '[מדבקה]' });
    expect(pendingCustomerText([{ ...m('1', 'inbound', 'מהמם'), forwarded: true }])).toMatchObject({ text: '[הודעה מועברת] מהמם' });
    expect(lineText(m('1', 'inbound', '👍', 'reaction'))).toBe('');
    expect(isAcknowledgement(m('1', 'inbound', '', 'sticker'))).toBe(true);
  });
  it('quotedLine: an older quoted message becomes the last line; the last line itself is not repeated', () => {
    const row = (id: string, direction: 'inbound' | 'outbound', body: string, replyToWamid: string | null = null) => ({ id, direction, senderType: direction === 'inbound' ? 'customer' : 'ai_bot', type: 'text', body, whatsappMessageId: `w${id}`, replyToWamid });
    const recent = [row('1', 'outbound', 'יש לך קעקועים?'), row('2', 'outbound', 'באיזה גודל?'), row('3', 'inbound', 'כן', 'w1')];
    const earlier = [{ id: '1', from: 'bot' as const, text: 'יש לך קעקועים?' }, { id: '2', from: 'bot' as const, text: 'באיזה גודל?' }];
    expect(quotedLine(recent, ['3'], earlier)).toEqual({ id: '1', from: 'bot', text: `${QUOTED_MARK} יש לך קעקועים?` });
    expect(quotedLine([...recent.slice(0, 2), row('3', 'inbound', 'קטן', 'w2')], ['3'], earlier)).toBeNull();
    expect(quotedLine([...recent.slice(0, 2), row('3', 'inbound', 'קטן', 'wgone')], ['3'], earlier)).toBeNull();
  });
  it('windowClosesFirst: the bot waits for its hours only while WhatsApp still lets it write then', () => {
    const now = new Date('2026-12-18T12:09:00Z');
    const window = new Date('2026-12-19T12:09:00Z');
    expect(windowClosesFirst({ now, botBack: new Date('2026-12-20T07:00:00Z'), window })).toBe(true);
    expect(windowClosesFirst({ now, botBack: new Date('2026-12-19T07:00:00Z'), window })).toBe(false);
    expect(windowClosesFirst({ now, botBack: now, window })).toBe(false);
    expect(windowClosesFirst({ now: new Date('2026-12-19T13:00:00Z'), botBack: new Date('2026-12-19T13:00:00Z'), window })).toBe(true);
    expect(windowClosesFirst({ now, botBack: now, window: null })).toBe(false);
    expect(windowHandoff({ window, botBack: new Date('2026-12-20T07:00:00Z'), timeZone: 'Asia/Jerusalem' })).toContain('יום ראשון 09:00');
  });
});

describe('holdAckDue (BC-088)', () => {
  const now = new Date('2027-01-04T10:00:00Z');
  const due = { control: 'staff', level: 'free', inBotHours: true, handedBy: 'bot_escalated', staffWroteSince: false, lastAckAt: null, now };

  it('tells a customer who writes after the bot handed over and before staff wrote', () => {
    expect(holdAckDue(due)).toBe(true);
    expect(holdAckDue({ ...due, lastAckAt: new Date(now.getTime() - 61 * 60_000) })).toBe(true);
  });

  it('stays quiet once staff wrote, when staff took it themselves, within the hour, outside bot hours or with the bot off', () => {
    expect(holdAckDue({ ...due, staffWroteSince: true })).toBe(false);
    expect(holdAckDue({ ...due, handedBy: 'staff_took' })).toBe(false);
    expect(holdAckDue({ ...due, lastAckAt: new Date(now.getTime() - 10 * 60_000) })).toBe(false);
    expect(holdAckDue({ ...due, inBotHours: false })).toBe(false);
    expect(holdAckDue({ ...due, level: 'off' })).toBe(false);
    expect(holdAckDue({ ...due, control: 'paused' })).toBe(false);
  });
});

describe('saidAtOf (B-18)', () => {
  const at = (id: string, body: string, day: number) => ({ id, body, timestamp: new Date(2026, 11, day, 20, 0) });

  it('reads day words as of the last waiting message that names a day', () => {
    const waiting = [at('1', 'היי', 25), at('2', 'אפשר מחר?', 26), at('3', 'תודה', 27)];
    expect(saidAtOf(waiting, ['1', '2', '3'])).toEqual(waiting[1]!.timestamp);
  });

  it('falls back to the first waiting message, and to nothing when none waits', () => {
    const waiting = [at('1', 'היי', 25), at('2', 'ורד קטן', 26)];
    expect(saidAtOf(waiting, ['1', '2'])).toEqual(waiting[0]!.timestamp);
    expect(saidAtOf(waiting, [])).toBeNull();
  });
});
