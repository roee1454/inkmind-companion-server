import { describe, expect, it } from 'vitest';
import { deliveryFor, pendingCustomerText } from './inbound.rules.js';

const m = (id: string, direction: 'inbound' | 'outbound', body: string | null, type = 'text') => ({ id, direction, type, body });

describe('pendingCustomerText (X3)', () => {
  it('reads the customer messages after the last bot message as one', () => {
    expect(pendingCustomerText([m('1', 'inbound', 'היי'), m('2', 'outbound', 'שלום'), m('3', 'inbound', 'רוצה לקבוע'), m('4', 'inbound', 'ייעוץ')])).toEqual({
      text: 'רוצה לקבוע\nייעוץ',
      lastId: '4',
      mediaIds: [],
    });
  });
  it('has nothing to read when the bot spoke last; a file alone is passed on', () => {
    expect(pendingCustomerText([m('1', 'inbound', 'היי'), m('2', 'outbound', 'שלום')])).toBeNull();
    expect(pendingCustomerText([m('1', 'inbound', null, 'image')])).toEqual({ text: '', lastId: '1', mediaIds: ['1'] });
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
});
