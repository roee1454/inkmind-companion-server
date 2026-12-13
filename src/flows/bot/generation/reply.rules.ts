/**
 * Normalizes punctuation in bot output to prevent excessive marks:
 * 1. Collapses duplicate exclamation marks while preserving single ! for warmth
 * 2. Removes em/en dashes and isolated hyphens (without adding unwanted commas)
 * 3. Preserves hyphens after Hebrew prepositions before numbers (e.g. ב-16:00, כ-45, ה-20.9)
 *    while removing unnatural hyphens before Hebrew words (e.g. ב-ראשון -> בראשון)
 * 4. Removes robotic commas before 'ו' or 'או'
 * 5. Removes greeting commas/periods (e.g. "היי, " -> "היי ")
 * 6. Collapses duplicate punctuation and whitespace
 */
export function cleanBotPunctuation(text: string): string {
  return text
    .replace(/!{2,}/g, '!')
    .replace(/\.{2,}/g, '.')
    .replace(/,{2,}/g, ',')
    .replace(/,\s*\./g, '.')
    .replace(/\.\s*,/g, '.')
    .replace(/\s*[—–]\s*/g, ' ')
    .replace(/\s+-\s+/g, ' ')
    .replace(/(?<![א-ת])([בהלכמ])-([א-ת]+)/g, '$1$2')
    .replace(/,\s*(ו[א-ת]+|או)(?![א-ת])/g, ' $1')
    .replace(/^(היי|שלום|אוקיי|הבנתי)[,\.]\s*/g, '$1 ')
    .replace(/[^\S\r\n]{2,}/g, ' ')
    .trim();
}

const INTERNAL_TAG = /<\/?[a-z_]{3,}[^>]*>/i;
const INTERNAL_MARKERS = [
  /\bcall_staff\b/,
  /\b(?:check_availability|get_available_slots|get_artist_schedule|resolve_date|collect_tattoo_info|choose_booking_track|confirm_booking_final|send_health_declaration_notice|request_cancel|request_reschedule|suggest_artists|answer_faq|start_booking|join_waitlist|record_nps_score|flag_earlier_preference)\b/,
  /הקשר מערכת/,
  /\btool_?(?:call|result|use)\b/i,
];

/**
 * The reason a reply must not reach a customer, or null when it is fine: it quotes the prompt's XML
 * tags, a tool name or the system-context marker, which means the model wrote its reasoning or the
 * instructions into the answer.
 */
export function findOutboundLeak(text: string): string | null {
  if (INTERNAL_TAG.test(text)) return 'xml_tag';
  for (const marker of INTERNAL_MARKERS) {
    if (marker.test(text)) return `marker:${marker.source.slice(0, 30)}`;
  }
  return null;
}
