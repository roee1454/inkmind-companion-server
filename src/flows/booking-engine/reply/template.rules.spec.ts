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
});
