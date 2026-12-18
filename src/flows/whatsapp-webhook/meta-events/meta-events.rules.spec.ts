import { describe, expect, it } from 'vitest';
import { accountNotice, echoBody, failedDeliveryHandoff, failedDeliveryNotice, isAccountField, windowExpiry } from './meta-events.rules.js';

describe('windowExpiry', () => {
  it('counts 24 hours from when the customer wrote, not from a late delivery', () => {
    const now = new Date('2026-12-18T12:00:00Z');
    expect(windowExpiry(now, new Date('2026-12-18T02:00:00Z')).toISOString()).toBe('2026-12-19T02:00:00.000Z');
    // A clock that runs ahead at Meta never stretches the window past 24 hours from now.
    expect(windowExpiry(now, new Date('2026-12-18T12:05:00Z')).toISOString()).toBe('2026-12-19T12:00:00.000Z');
  });
});

describe('failed delivery', () => {
  it('tells staff the reason in their words, or Meta’s title when it has none', () => {
    expect(failedDeliveryNotice({ customer: 'Jane', byBot: false, error: { code: 131047, title: 'Re-engagement message' } }).message).toContain('תבנית מאושרת');
    expect(failedDeliveryNotice({ customer: 'Jane', byBot: true, error: { code: 1, title: 'Weird' } }).message).toBe('הודעה של הבוט לJane לא הגיעה אליו: Weird.');
    expect(failedDeliveryHandoff(undefined)).toContain('סיבה לא ידועה');
  });
});

describe('accountNotice', () => {
  const notice = (field: string, event: string | null, details: Record<string, string> = {}) => accountNotice({ field, event, details });
  it('speaks up when messages may stop arriving, and stays quiet otherwise', () => {
    expect(notice('message_template_status_update', 'APPROVED')).toBeNull();
    expect(notice('message_template_status_update', 'PAUSED', { message_template_name: 'hold_reminder' })?.message).toContain('"hold_reminder"');
    expect(notice('template_category_update', null, { new_category: 'UTILITY' })).toBeNull();
    expect(notice('template_category_update', null, { new_category: 'MARKETING' })?.message).toContain('UTILITY');
    expect(notice('phone_number_quality_update', 'UPGRADE')).toBeNull();
    expect(notice('phone_number_quality_update', 'FLAGGED')?.type).toBe('warning');
    expect(notice('account_update', 'ACCOUNT_VIOLATION')?.type).toBe('error');
    expect(notice('history', null)).toBeNull();
    expect(isAccountField('history')).toBe(false);
  });
});

describe('echoBody', () => {
  it('shows a file sent from the phone as a labelled line, never an empty frame', () => {
    expect(echoBody('text', ' היי ')).toBe('היי');
    expect(echoBody('image', 'סקיצה')).toBe('[תמונה] סקיצה (נשלח מהטלפון)');
    expect(echoBody('sticker', '')).toBe('[מדבקה] (נשלח מהטלפון)');
  });
});
