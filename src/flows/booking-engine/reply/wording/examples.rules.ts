import type { SayWhat } from './goals.rules.js';

// BC-184: the owner's short conversations (prompts/examples.md), at least three for each situation. The model takes a
// single example almost word for word, and all of them in every reply would teach it to answer something nobody asked, so
// a reply is given only the ones of what it has to say. What the engine cannot tell apart from its goal (a joke, a
// customer who is late, a question about tattoos) is in prompts/voice.md, which every reply reads.

/** A situation of prompts/examples.md, and the goals it shows. A goal that is in none is worded by the guide alone. */
export const SITUATIONS = {
  // Not `haggle`: these end by asking whether to set an appointment, which is asked only with `ask_to_book` (BC-183).
  too_expensive: ['ask_to_book'],
  opening: ['greeting', 'offer_booking', 'ask_kind'],
  vague_idea: ['ask_missing_details'],
  waiting_for_estimate: ['waiting_for_artist', 'sent_to_artist'],
  unclear: ['ask_again'],
  undecided: ['not_now'],
  big_piece: ['suggest_consultation', 'consultation_needed'],
  slot_taken: ['slot_taken', 'day_full', 'part_full'],
  waiting_for_approval: ['checking_with_staff', 'still_checking'],
  deposit_sent: ['claim_received', 'proof_received', 'proof_in_review', 'payment_noted'],
  health_form: ['sign_form_first', 'remind_to_sign', 'form_not_received'],
  cancel: ['confirm_cancel', 'appointment_cancelled', 'cancel_needs_staff'],
  move: ['confirm_reschedule', 'reschedule_opened', 'confirm_new_slot'],
  unhappy: ['handed_to_staff'],
  someone_else: ['participant_queued', 'participant_next', 'other_person'],
  back_after_a_break: ['offer_resume', 'nudge'],
  how_much: ['price_needs_details'],
  choosing_artist: ['list_artists', 'artist_declined'],
  free_hours: ['offer_day_slots', 'availability_answer'],
  design_change: ['change_passed_on'],
  one_moment: ['hold_on'],
  are_you_a_bot: ['about_bot'],
} as const satisfies Record<string, readonly SayWhat[]>;

export type Situation = keyof typeof SITUATIONS;
export type Examples = Record<Situation, readonly string[]>;

const isSituation = (key: string): key is Situation => Object.hasOwn(SITUATIONS, key);

/** The conversations of a file of `## situation: title` headings, each a `<chat>` block. An unknown or empty situation is an error at startup. */
export function parseExamples(markdown: string): Examples {
  const found: Partial<Examples> = {};
  for (const section of markdown.split(/^## /mu).slice(1)) {
    const key = section.slice(0, section.indexOf(':'));
    if (!isSituation(key)) throw new Error(`examples.md: unknown situation "${key}"`);
    found[key] = section.match(/<chat>[\s\S]*?<\/chat>/gu) ?? [];
  }
  const empty = (Object.keys(SITUATIONS) as Situation[]).filter((key) => !found[key]?.length);
  if (empty.length) throw new Error(`examples.md: no examples for ${empty.join(', ')}`);
  return found as Examples;
}

/** The conversations that show what this reply has to say, each once, in the order of its goals. */
export function examplesFor(goals: readonly SayWhat[], examples: Examples): string[] {
  const situations = goals.flatMap((goal) => (Object.keys(SITUATIONS) as Situation[]).filter((s) => (SITUATIONS[s] as readonly SayWhat[]).includes(goal)));
  return [...new Set(situations)].flatMap((s) => examples[s]);
}
