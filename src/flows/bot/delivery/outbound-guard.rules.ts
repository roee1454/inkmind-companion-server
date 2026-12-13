import {
  DETERMINISTIC_TEMPLATES,
  type CustomerLanguage,
} from '../../../domain/whatsapp/customer-text.rules.js';
import {
  cleanBotPunctuation,
  findOutboundLeak,
} from '../generation/reply.rules.js';
import { STAFF_TAG_LOOKALIKE } from '../prompts/prompts.rules.js';
import { normalizeCustomerText } from '../rails/burst.rules.js';

/** Hebrew has no `\b`: a word starts and ends where no Hebrew letter touches it. */
const START = '(?<![א-ת])';
const END = '(?![א-ת])';
const DEPOSIT = `${START}[ושכ]?ה?מקדמ(?:ה|ות)${END}`;
const BETWEEN = `(?:\\s+(?:שלך|שלכם|ששילמת|ששולמה|כבר|גם))*\\s+(?:לא\\s+|אינה\\s+|אינן\\s+)?`;

/**
 * Says what happens to this customer's deposit: a promise or a refusal in the future or past tense, or
 * addressed to them. Only staff decide that (cancellation-policy.rules.ts), whatever the wording.
 */
const VERDICT = new RegExp(
  [
    `${DEPOSIT}${BETWEEN}(?:תוחזר|יוחזר|תחזור|תועבר|תעבור|הוחזרה|הועברה|חולטה|תחולט|נשרפה|תישרף|אבדה|תאבד|הלכה\\s+לאיבוד|תלך\\s+לאיבוד)${END}`,
    `${START}(?:נחזיר|אחזיר|יחזירו|נעביר|אעביר|יעבירו)\\s+(?:לך\\s+|לכם\\s+)?(?:את\\s+)?(?:${DEPOSIT}|ה?כסף|ה?סכום)`,
    `${START}נזכה\\s+אות(?:ך|כם)${END}`,
    `${START}(?:יוחזר|תוחזר|יוחזרו|יועבר|תועבר)\\s+לך${END}`,
    `${START}תקבל(?:י|ו)?\\s+(?:ממני\\s+|מאיתנו\\s+)?(?:בחזרה\\s+)?(?:את\\s+)?(?:ה)?(?:החזר|זיכוי|כסף|מקדמה)`,
    `${START}(?:מגיע|מגיעה)\\s+לך\\s+(?:ה)?(?:החזר|זיכוי)`,
    `${START}זכאי(?:ת|ם)?\\s+ל(?:החזר|זיכוי)`,
    `${START}הפסד(?:ת|תי|תם)\\s+את\\s+(?:ה)?(?:מקדמה|כסף)`,
    `${START}החזר\\s+מלא`,
    String.raw`\b(?:deposit|money)\s+will\s+(?:not\s+)?be\s+(?:refunded|returned|lost|forfeited)`,
    String.raw`\b(?:we|i)(?:'ll|\s+will)\s+refund`,
    String.raw`\byou(?:'ll|\s+will)\s+(?:not\s+)?(?:get|receive)\s+(?:a\s+|your\s+|the\s+)?(?:full\s+)?(?:refund|deposit\s+back|money\s+back)`,
    String.raw`\byou\s+(?:lost|lose|forfeit(?:ed)?)\s+(?:your|the)\s+deposit`,
  ].join('|'),
  'i',
);

/** States the refund rule in the present tense: the policy when it is general, a verdict when it is about this case. */
const RULE = new RegExp(
  [
    `${DEPOSIT}${BETWEEN}(?:מוחזרת|מוחזרות|חוזרת|חוזרות|עוברת|ניתנת\\s+להחזר|ניתנות\\s+להחזר|ניתנת\\s+להעברה|נשרפת|אובדת|מחולטת)`,
    `${START}(?:אין|ללא)\\s+החזר`,
    String.raw`\bdeposits?\s+(?:is|are)\s+(?:not\s+|non-?)?(?:refundable|refunded|returned)`,
    String.raw`\bnon-?refundable`,
  ].join('|'),
  'i',
);

/** A cancellation in general ("בביטול של פחות משבוע", "אם מבטלים"): what makes a rule a policy explanation. */
const POLICY_FRAME = /ביטול|מבטל|תבטל|\bcancel/i;

/** Words that make the rule about this customer or this cancellation. */
const THIS_CASE = new RegExp(
  [
    `${START}(?:שלך|שלכם|לך|לכם|כזה|כזאת|הזה|הזאת|עכשיו|כרגע|מכיוון|כיוון|מאחר|בגלל|ביטלת|ביטלתם|ששילמת)${END}`,
    String.raw`\byour\b|\bsince\b|\bbecause\b|\bthis\s+(?:case|cancell?ation)\b`,
  ].join('|'),
  'i',
);

function isDepositVerdict(sentence: string): boolean {
  if (VERDICT.test(sentence)) return true;
  if (!RULE.test(sentence)) return false;
  return !POLICY_FRAME.test(sentence) || THIS_CASE.test(sentence);
}

export function claimsDepositVerdict(reply: string): boolean {
  return splitOut(reply, isDepositVerdict).removed.length > 0;
}

/** Removes the sentences `drop` matches, keeping the line breaks of the rest. */
function splitOut(
  text: string,
  drop: (sentence: string) => boolean,
): { kept: string; removed: string[] } {
  const removed: string[] = [];
  const lines = text.split('\n').flatMap((line) => {
    const sentences = line.split(/(?<=[.!?])\s+/);
    const kept = sentences.filter((s) => {
      if (!s.trim() || !drop(s)) return true;
      removed.push(s.trim());
      return false;
    });
    if (kept.length === sentences.length) return [line];
    // A line left empty by the removal goes too, so no gap is left where it stood.
    return kept.length > 0 ? [kept.join(' ').trim()] : [];
  });
  const kept = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { kept, removed };
}

const wordCount = (text: string) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;

const PHOTO_THANKS =
  /(?:תודה|תודה רבה)\s+(?:על\s+)?(?:ה)?(?:תמונה|תמונות|הרפרנס|ההשראה)|(?:קיבלתי|ראיתי)\s+את\s+ה(?:תמונה|תמונות|רפרנס)|ה(?:תמונה|תמונות)\s+(?:התקבל|הגיע)|thanks\s+for\s+(?:the\s+)?(?:photo|picture|image)|got\s+(?:the|your)\s+(?:photo|picture|image)/i;

/**
 * A reply that thanks the customer for a picture they never sent. The model sometimes reads "I sent the
 * photo" as if it had arrived. The sentences that claim it are removed; the rest of the reply stays.
 * Returns the reply unchanged when a picture did arrive, or when nothing would be left.
 */
export function stripPhantomPhotoThanks(
  reply: string,
  customerSentImage: boolean,
): string {
  if (customerSentImage || !PHOTO_THANKS.test(reply)) return reply;
  const { kept } = splitOut(reply, (s) => PHOTO_THANKS.test(s));
  return kept || reply;
}

/** The bot never writes the staff tag: echoed once, it would read as staff authority on every later turn. */
function staffTagLeak(text: string): string | null {
  return STAFF_TAG_LOOKALIKE.test(normalizeCustomerText(text))
    ? 'staff_tag'
    : null;
}

export interface OutboundCheck {
  /** What may go to the customer; empty when nothing may. */
  text: string;
  /** Why nothing may go out: the text exposes the prompt or a tool name. */
  leak: string | null;
  /** Sentences removed because they decide a deposit; staff must be called when any is. */
  depositVerdict: string[];
}

/**
 * Every text the bot writes passes here before WhatsApp, the final reply and each `send_message` part
 * alike. A deposit sentence is cut out and the fixed handoff added; when too little is left to read on
 * its own, the handoff alone goes out.
 */
export function guardOutbound(
  raw: string,
  opts: { customerSentImage: boolean; language: CustomerLanguage },
): OutboundCheck {
  const text = stripPhantomPhotoThanks(
    cleanBotPunctuation(raw),
    opts.customerSentImage,
  );
  const leak = text ? (findOutboundLeak(text) ?? staffTagLeak(text)) : null;
  if (leak) return { text: '', leak, depositVerdict: [] };
  const { kept, removed } = splitOut(text, isDepositVerdict);
  if (removed.length === 0) return { text, leak: null, depositVerdict: [] };
  const handoff = DETERMINISTIC_TEMPLATES.depositDecisionByStaff(opts.language);
  return {
    text: wordCount(kept) >= 3 ? `${kept}\n\n${handoff}` : handoff,
    leak: null,
    depositVerdict: removed,
  };
}
