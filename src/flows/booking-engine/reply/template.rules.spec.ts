import { ENGINE_TEMPLATES, templateFor } from './template.rules.js';

const now = new Date(2026, 11, 16, 10, 0);

describe('templateFor', () => {
  it('B-34: a waitlist offer, removal and expiry each have a template', () => {
    const offer = templateFor(new Set(['hold_slot_for_offer', 'send_offer']), null, 'דנה', now, null, { start: new Date(2026, 11, 23, 14, 0) });
    expect(offer).toEqual({ name: ENGINE_TEMPLATES.waitlistOffer, params: ['דנה', 'רביעי 23.12', '14:00'], language: 'he' });
    expect(templateFor(new Set(['send_removed']), null, 'דנה', now)?.name).toBe(ENGINE_TEMPLATES.waitlistRemoved);
    expect(templateFor(new Set(['send_expired']), null, null, now)).toEqual({ name: ENGINE_TEMPLATES.waitlistExpired, params: ['לך'], language: 'he' });
  });
  it('B-58: an English conversation gets the English version, with English weekdays', () => {
    const offer = templateFor(new Set(['send_offer']), null, 'Dana', now, null, { start: new Date(2026, 11, 23, 14, 0) }, 'en');
    expect(offer).toEqual({ name: ENGINE_TEMPLATES.waitlistOffer, params: ['Dana', 'Wednesday 23.12', '14:00'], language: 'en' });
    expect(templateFor(new Set(['send_nudge']), null, null, now, null, null, 'en')).toEqual({ name: ENGINE_TEMPLATES.nudge, params: ['there'], language: 'en' });
  });
  it('an offer with no slot known has no template', () => {
    expect(templateFor(new Set(['send_offer']), null, 'דנה', now, null, { start: null })).toBeNull();
  });
  it('BC-192: a booked appointment has its day, hour and artist', () => {
    const booked = { start: new Date(2026, 11, 20, 12, 0), artistName: 'נועה', hoursLeft: null };
    expect(templateFor(new Set(['send_booking_confirmed']), booked, 'דנה', now)).toEqual({ name: ENGINE_TEMPLATES.booked, params: ['דנה', 'ראשון 20.12', '12:00', 'נועה'], language: 'he' });
  });
  it('BC-078: a template with an empty parameter has none (Meta refuses it), so staff are told instead', () => {
    expect(templateFor(new Set(['send_review_request']), null, 'דנה', now, { googleReviewLink: null })).toBeNull();
    expect(templateFor(new Set(['send_review_request']), null, 'דנה', now, { googleReviewLink: 'https://g.page/r' })?.params).toEqual(['דנה', 'https://g.page/r']);
    const held = { start: new Date(2026, 11, 20, 12, 0), artistName: 'נועה', hoursLeft: null };
    expect(templateFor(new Set(['send_hold_reminder']), held, 'דנה', now)).toBeNull();
  });
});
