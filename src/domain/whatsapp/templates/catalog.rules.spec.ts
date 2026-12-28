import { ENGINE_TEMPLATE_NAMES, TEMPLATE_CATALOG } from './catalog.rules.js';

describe('TEMPLATE_CATALOG', () => {
  it('describes every template the bot engine sends, with a step of the journey', () => {
    for (const name of ENGINE_TEMPLATE_NAMES) {
      const info = TEMPLATE_CATALOG[name];
      expect(info, name).toBeDefined();
      expect(info!.label, name).not.toBe('');
      expect(info!.step, name).toBeGreaterThanOrEqual(1);
      expect(info!.step, name).toBeLessThanOrEqual(7);
    }
  });

  it('matches the parameter counts the engine sends', () => {
    const counts: Record<string, number> = {
      appointment_booked: 4,
      appointment_moved: 4,
      appointment_artist_changed: 5,
      tattoo_estimate: 4,
      appointment_reminder_3d: 4,
      appointment_reminder_1d: 3,
      hold_reminder: 4,
      hold_released: 2,
      booking_nudge: 1,
      review_request: 2,
      healing_check_next_session: 1,
      waitlist_slot_held: 3,
      waitlist_request_closed: 1,
      waitlist_request_ended: 1,
    };
    expect(Object.keys(counts).sort()).toEqual(
      [...ENGINE_TEMPLATE_NAMES].sort(),
    );
    for (const [name, n] of Object.entries(counts))
      expect(TEMPLATE_CATALOG[name]!.variables, name).toHaveLength(n);
  });
});
