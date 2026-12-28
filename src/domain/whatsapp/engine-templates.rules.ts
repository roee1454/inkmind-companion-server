// Outside WhatsApp's 24-hour window only an approved Meta template reaches the customer (Roee,
// 2026-12-14: utility templates for the engine's timer messages). The two appointment reminders reuse
// the templates the lifecycle reminders already send; the others are new and need Meta approval
// (texts in docs/runbooks/whatsapp-templates.md). Each one also has an English version under the same name (B-58).

export const ENGINE_TEMPLATES = {
  /** {{1}} name, {{2}} day and date, {{3}} time, {{4}} artist (BC-192: the bot or staff booked the appointment). */
  booked: 'appointment_booked',
  /** {{1}} name, {{2}} day and date, {{3}} time, {{4}} artist (BC-199: staff moved the appointment to another time). */
  moved: 'appointment_moved',
  /** {{1}} name, {{2}} new artist, {{3}} previous artist, {{4}} day and date, {{5}} time (BC-199: asks whether it suits them). */
  artistChanged: 'appointment_artist_changed',
  /** {{1}} name, {{2}} day and date, {{3}} time, {{4}} artist. */
  reminder3d: 'appointment_reminder_3d',
  /** {{1}} name, {{2}} time, {{3}} artist. */
  reminder1d: 'appointment_reminder_1d',
  /** {{1}} name, {{2}} artist, {{3}} price range, {{4}} length of a session (BC-193). */
  estimate: 'tattoo_estimate',
  /** {{1}} name, {{2}} day and date, {{3}} time, {{4}} hours left. */
  holdReminder: 'hold_reminder',
  /** {{1}} name, {{2}} day and date. */
  holdExpired: 'hold_released',
  /** {{1}} name. */
  nudge: 'booking_nudge',
  /** {{1}} name, {{2}} Google review link (the lifecycle's template, A23). */
  review: 'review_request',
  /** {{1}} name (the lifecycle's healing check that invites the next session, A24). */
  nextSession: 'healing_check_next_session',
  /** {{1}} name, {{2}} day and date, {{3}} time (B-34: a freed slot offered from the waitlist). */
  waitlistOffer: 'waitlist_slot_held',
  /** {{1}} name (two offers lapsed: off the list). */
  waitlistRemoved: 'waitlist_request_closed',
  /** {{1}} name (the wait ended with no slot). */
  waitlistExpired: 'waitlist_request_ended',
} as const;
