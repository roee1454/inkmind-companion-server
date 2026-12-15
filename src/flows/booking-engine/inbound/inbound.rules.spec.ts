import { describe, expect, it } from 'vitest';
import { deliveryFor, pendingCustomerText } from './inbound.rules.js';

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
