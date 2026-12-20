import { describe, expect, it } from 'vitest';
import { parkedNotice, staffNoticesFor } from './notify.rules.js';

const step = (entity: 'booking_requests' | 'conversations', effects: string[]) => ({ entity, id: 'x', event: 'e', from: 'a', to: 'b', effects });

describe('staffNoticesFor', () => {
  it('tells the team about new cards and handoffs, once each, and nothing about customer-only effects', () => {
    const notices = staffNoticesFor([step('booking_requests', ['open_estimate_card', 'tell_sent_to_artist']), step('conversations', ['notify_staff', 'tell_customer_staff_will_answer']), step('booking_requests', ['open_estimate_card'])]);
    expect(notices.map((n) => n.notice.title)).toEqual(['בקשה להערכת מחיר', 'שיחה צריכה צוות']);
    expect(notices[1]!.notice.link).toBe('conversation');
  });
});

describe('parkedNotice (BC-087)', () => {
  const now = new Date('2027-01-04T08:00:00Z');
  const facts = { customerName: 'דנה', question: 'יש חניה ליד?', askCount: 1, hoursWaiting: 2, window: new Date('2027-01-04T20:00:00Z'), now, timeZone: 'Asia/Jerusalem' };

  it('names the customer and the question, and until when a plain message still reaches them', () => {
    const n = parkedNotice('notify_parked', facts)!;
    expect(n.message).toContain('דנה');
    expect(n.message).toContain('יש חניה ליד?');
    expect(n.message).toContain('22:00');
    expect(n.link).toBe('conversation');
  });

  it('reminds, escalates and counts a repeated question; a closed window asks for a template', () => {
    expect(parkedNotice('remind_parked', facts)!.message).toContain('2 שעות');
    expect(parkedNotice('escalate_parked', { ...facts, hoursWaiting: 6 })!.type).toBe('warning');
    expect(parkedNotice('notify_asked_again', { ...facts, askCount: 3 })!.message).toContain('3 פעמים');
    expect(parkedNotice('remind_parked', { ...facts, window: new Date(now.getTime() - 1) })!.message).toContain('בתבנית');
    expect(parkedNotice('something_else', facts)).toBeNull();
  });
});
