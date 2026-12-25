import { type CaughtUp, caughtAnything } from '../../interpret/catch-up.rules.js';
import { artistByName } from '../words.rules.js';
import { decideTurn } from '../turn.rules.js';
import type { RequestData, TurnDecision, TurnInput } from './decision.rules.js';

/** States a tattoo request can still turn into a consultation from (the machine's `consultation_accepted`). */
const TO_CONSULTATION = new Set(['collecting_details', 'awaiting_estimate', 'choosing_slot']);

/**
 * BC-180: the conversation is given back with no new message from the customer. What staff and the customer settled
 * meanwhile moves the booking as if the customer had said it now ("אקבע לך ייעוץ אצלי" opens a consultation with that
 * artist). Null when nothing there moves it: the open question is asked again, or the bot has nothing to say.
 */
export function decidePickUp(input: TurnInput, caught: CaughtUp | null, requestKind: string | null): TurnDecision | null {
  if (!caught || (!caughtAnything(caught) && !input.media)) return null;
  // Pictures are kept with the request whatever is decided: here only their details stage waits for them.
  const decide = () => decideTurn({ ...input, media: 0 });
  const f = input.focus;
  if (!f) return caught.kind || caught.slotText || hasDetails(caught) ? decide() : null;
  // With an appointment booked, "קבעתי לך ייעוץ" is as likely about that one: nothing new is opened from staff's words.
  if (f.entity === 'appointment') return null;

  const artistId = caught.artist ? artistByName(input.artists, caught.artist) : null;
  if (caught.kind === 'consultation' && requestKind === 'session') {
    const { description, placement, size } = caught;
    const details = { ...(description ? { description } : {}), ...(placement ? { placement } : {}), ...(size === null ? {} : { size }) };
    const data: RequestData = { kind: 'consultation', ...(hasDetails(caught) ? { details } : {}), ...(artistId ? { artistId } : {}), ...(caught.slotText ? { slotText: caught.slotText } : {}) };
    if (TO_CONSULTATION.has(f.state)) return { do: 'request_event', id: f.id, event: 'consultation_accepted', data };
    if (f.state === 'choosing_artist' && artistId) return { do: 'request_event', id: f.id, event: 'artist_chosen', data };
  }
  switch (f.state) {
    case 'choosing_kind':
      return caught.kind ? decide() : null;
    case 'choosing_artist':
      return artistId ? decide() : null;
    case 'collecting_details':
      if (!hasDetails(caught) && input.media) return { do: 'request_event', id: f.id, event: 'details_given', data: {} };
      return hasDetails(caught) ? decide() : null;
    case 'awaiting_estimate':
      return hasDetails(caught) ? decide() : null;
    case 'choosing_slot':
      return caught.slotText ? decide() : null;
    // The time on the table stands unless the customer said yes to another one staff offered.
    case 'confirming_slot':
    case 'awaiting_staff':
      return input.agreedSlot ? decide() : null;
    default:
      return null;
  }
}

function hasDetails(c: CaughtUp): boolean {
  return Boolean(c.description || c.placement || c.size !== null);
}
