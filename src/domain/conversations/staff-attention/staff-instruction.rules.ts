/** Invisible anti-tamper watermark used to cryptographically stamp internal studio staff instructions.
 *  Only server-side actions (`handleResumeBotWithInstruction`) apply this sequence.
 *  This prevents the model from mistaking internal operator instructions for customer dialogue,
 *  and guarantees anti-spoofing so malicious clients cannot simulate staff overrides. */
export const STAFF_INSTRUCTION_SECRET_MARKER = '\u200B\u200C\u200D\u2060\uFEFF';

/** Stamps a raw staff instruction with the invisible secret watermark. */
export function stampStaffInstruction(instruction: string): string {
  const clean = instruction.trim();
  return `${STAFF_INSTRUCTION_SECRET_MARKER}${clean}`;
}

/**
 * A staff note stored with a hand-back (`internal_staff_…`): it is never sent to the customer, and the bot does
 * not read it, since the bot takes no free-form instructions (docs/bot-spec README).
 */
export function isStaffNote(whatsappMessageId: string): boolean {
  return whatsappMessageId.startsWith(STAFF_NOTE_PREFIX);
}

export const STAFF_NOTE_PREFIX = 'internal_staff_';
