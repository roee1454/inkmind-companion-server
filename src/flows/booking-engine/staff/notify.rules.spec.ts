import { describe, expect, it } from 'vitest';
import { staffNoticesFor } from './notify.rules.js';

const step = (entity: 'booking_requests' | 'conversations', effects: string[]) => ({ entity, id: 'x', event: 'e', from: 'a', to: 'b', effects });

describe('staffNoticesFor', () => {
  it('tells the team about new cards and handoffs, once each, and nothing about customer-only effects', () => {
    const notices = staffNoticesFor([step('booking_requests', ['open_estimate_card', 'tell_sent_to_artist']), step('conversations', ['notify_staff', 'tell_customer_staff_will_answer']), step('booking_requests', ['open_estimate_card'])]);
    expect(notices.map((n) => n.notice.title)).toEqual(['בקשה להערכת מחיר', 'שיחה צריכה צוות']);
    expect(notices[1]!.notice.link).toBe('conversation');
  });
});
