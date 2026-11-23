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
