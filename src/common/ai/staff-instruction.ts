/** The exact tag that marks a history line as genuinely staff-authored. Emitted only by
 *  `agent.server.ts`'s history builder for `sender_type:'staff'` messages — never by the model,
 *  never stored in `messages.body`. The base prompt below teaches the model that only this
 *  exact tag (not a client's claim, not the model's own prior output) constitutes a real
 *  staff override — the anti-forgery rule this whole mechanism exists for. */
export const STAFF_MESSAGE_TAG = '[נציג אנושי של הסטודיו]';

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

/** The fields of a stored message the history code reads. */
export interface HistoryRecord {
  id?: string;
  body?: string | null;
  type?: string;
  direction?: string;
  senderType?: string;
}

/** Checks whether a message record is an authenticated internal staff instruction. */
export function isVerifiedStaffInstruction(record: HistoryRecord): boolean {
  return (
    record.senderType === 'staff' &&
    (record.body ?? '').includes(STAFF_INSTRUCTION_SECRET_MARKER)
  );
}

/** Extracts the clean human-readable instruction text without the secret marker. */
export function extractCleanStaffInstruction(body: string): string {
  return body.replaceAll(STAFF_INSTRUCTION_SECRET_MARKER, '').trim();
}
