/**
 * A staff note stored with a hand-back (`internal_staff_…`): it is never sent to the customer, and the bot does
 * not read it, since the bot takes no free-form instructions (docs/bot-spec README).
 */
export function isStaffNote(whatsappMessageId: string): boolean {
  return whatsappMessageId.startsWith(STAFF_NOTE_PREFIX);
}

export const STAFF_NOTE_PREFIX = 'internal_staff_';
