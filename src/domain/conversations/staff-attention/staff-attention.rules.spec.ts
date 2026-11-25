import { describe, expect, it } from 'vitest';
import {
  STAFF_REASON_LABELS,
  attentionLabel,
  hasStaffActionButtons,
  inboxBucket,
} from './staff-attention.rules.js';

/** Ported from conversations-redesign.test.ts (canonical labels, staff action buttons). */
describe('staff attention', () => {
  it('has one Hebrew label for each reason staff have to step in', () => {
    expect(STAFF_REASON_LABELS.price_offering).toBe('הצעת מחיר');
    expect(STAFF_REASON_LABELS.receipt_verification).toBe('אימות תשלום');
    expect(STAFF_REASON_LABELS.consultation_alert).toBe('נדרש ייעוץ');
    expect(STAFF_REASON_LABELS.slot_conflict).toBe('התנגשות תורים');
    expect(STAFF_REASON_LABELS.cancel_request).toBe('בקשת ביטול');
  });

  it('shows action buttons where a person has to act', () => {
    for (const conversation of [
      { state: 'AWAIT_PRICE_OFFER' },
      { state: 'AWAIT_PAYMENT' },
      { staffCallReason: 'cancel_request' },
      { staffCallReason: 'slot_conflict' },
      { status: 'escalated' },
      { staffCallReason: 'consultation_alert' },
    ])
      expect(
        hasStaffActionButtons(conversation),
        JSON.stringify(conversation),
      ).toBe(true);
  });

  it('shows none where the bot is still on it', () => {
    for (const state of [
      'AWAIT_HEALTH_NOTICE',
      'AWAIT_FINAL_CONFIRMATION',
      'COLLECTING_INFO',
      'NEW',
      'AWAITING_APPOINTMENT',
    ])
      expect(hasStaffActionButtons({ state }), state).toBe(false);
  });

  it('says why in a few words, and a state outranks the call reason', () => {
    expect(
      attentionLabel({ state: 'AWAIT_PAYMENT', staffCallReason: 'complaint' }),
    ).toBe('מקדמה לאישור');
    expect(attentionLabel({ staffCallReason: 'complaint' })).toBe('תלונה');
    expect(attentionLabel({ staffCallReason: 'something_new' })).toBe(
      'ממתין למענה',
    );
    expect(attentionLabel({ status: 'escalated' })).toBe('ממתין למענה');
    expect(
      attentionLabel({ state: 'COLLECTING_INFO', status: 'bot_active' }),
    ).toBeNull();
  });

  it('files a conversation that needs a person under the waiting bucket even when the bot is nominally active', () => {
    expect(
      inboxBucket({ state: 'AWAIT_PRICE_OFFER', status: 'bot_active' }),
    ).toBe('escalated');
    expect(
      inboxBucket({ state: 'COLLECTING_INFO', status: 'bot_active' }),
    ).toBe('bot_active');
  });
});
