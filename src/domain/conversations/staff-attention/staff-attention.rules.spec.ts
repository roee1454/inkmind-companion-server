import { describe, expect, it } from 'vitest';
import {
  STAFF_REASON_LABELS,
  attentionLabel,
  hasStaffActionButtons,
  inboxBucket,
  staffCallDetailsOf,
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

describe('staffCallDetailsOf', () => {
  it('shows the explanation of the current call only', () => {
    const context = { reason: 'consultation_alert', details: 'זיהום אפשרי' };
    expect(
      staffCallDetailsOf({
        staffCallReason: 'consultation_alert',
        staffCallContext: context,
      }),
    ).toBe('זיהום אפשרי');
    expect(
      staffCallDetailsOf({
        staffCallReason: 'complaint',
        staffCallContext: context,
      }),
    ).toBeNull();
    expect(
      staffCallDetailsOf({
        staffCallReason: 'complaint',
        staffCallContext: null,
      }),
    ).toBeNull();
  });
});

describe('every reason a conversation can be handed over for', () => {
  it('has a label for staff', () => {
    const all = [
      // The codes the bot can pick in `call_staff`, and the ones the server sets itself.
      'price_offering',
      'receipt_verification',
      'slot_conflict',
      'artist_assignment',
      'reschedule_request',
      'cancel_request',
      'complaint',
      'unhandled_query',
      'consultation_alert',
      'security_alert',
      'touch_up_request',
      'no_show',
      'system_whatsapp_error',
      'system_database_error',
      'system_model_error',
    ];
    for (const reason of all) expect(STAFF_REASON_LABELS[reason]).toBeTruthy();
  });
});
