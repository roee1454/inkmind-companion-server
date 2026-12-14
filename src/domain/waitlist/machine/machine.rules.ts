import { defineMachine } from '../../../platform/machines/machine.rules.js';

// docs/bot-spec/05-waitlist.md. A freed slot is offered to each entry at most once, so an
// unanswered offer can never loop back to the same customer.

export type WaitlistMachineState = 'waiting' | 'offered' | 'accepted' | 'expired' | 'removed';

export type WaitlistMachineEvent =
  | 'slot_freed'
  | 'accepted'
  | 'declined'
  | 'offer_timer_due'
  | 'expiry_due'
  | 'left';

export interface WaitlistMachineFacts {
  /** This entry already had this slot offered once. */
  readonly slotOfferedBefore: boolean;
  /** Offers this entry let lapse before the current one. */
  readonly lapsedOffers: number;
}

export type WaitlistMachineEffect =
  | 'hold_slot_for_offer'
  | 'send_offer'
  | 'book_or_open_request'
  | 'offer_next'
  | 'send_removed'
  | 'send_expired';

export const waitlistMachine = defineMachine<WaitlistMachineState, WaitlistMachineEvent, WaitlistMachineFacts, WaitlistMachineEffect>({
  name: 'waitlist',
  states: ['waiting', 'offered', 'accepted', 'expired', 'removed'],
  initial: ['waiting'],
  final: ['accepted', 'expired', 'removed'],
  on: {
    waiting: {
      slot_freed: [{ to: 'offered', guard: (f) => !f.slotOfferedBefore, actors: ['system'], effects: ['hold_slot_for_offer', 'send_offer'] }],
      expiry_due: [{ to: 'expired', actors: ['timer'], effects: ['send_expired'] }],
      left: [{ to: 'removed', actors: ['customer', 'staff'] }],
    },
    offered: {
      accepted: [{ to: 'accepted', actors: ['customer'], effects: ['book_or_open_request'] }],
      declined: [{ to: 'removed', actors: ['customer'], effects: ['offer_next'] }],
      offer_timer_due: [
        { to: 'removed', guard: (f) => f.lapsedOffers >= 1, actors: ['timer'], effects: ['offer_next', 'send_removed'] },
        { to: 'waiting', actors: ['timer'], effects: ['offer_next'] },
      ],
      left: [{ to: 'removed', actors: ['customer', 'staff'], effects: ['offer_next'] }],
    },
  },
});
