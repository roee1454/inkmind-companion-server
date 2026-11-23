/**
 * The inbox line for a message. Ported from pocketbase/pb_hooks/lib/conversation-preview.js.
 * Pure: no Nest or Prisma imports.
 */

export const MAX_PREVIEW = 140;

/** What the inbox shows for a message with no text. */
const MEDIA_LABELS: Record<string, string> = {
  image: 'תמונה',
  audio: 'הודעה קולית',
  video: 'סרטון',
  document: 'מסמך',
  sticker: 'מדבקה',
  location: 'מיקום',
};

export interface PreviewInput {
  whatsappMessageId: string;
  type: string;
  body: string | null;
}

/**
 * The inbox line for a message, or null when the message should not replace the previous one: a staff
 * instruction to the bot (never sent to the customer) or a reaction.
 */
export function previewOf(message: PreviewInput): string | null {
  if (message.whatsappMessageId.startsWith('internal_staff_')) return null;
  if (message.type === 'reaction') return null;
  const body = (message.body ?? '').replace(/\s+/g, ' ').trim();
  const text = body || MEDIA_LABELS[message.type] || '';
  if (!text) return null;
  return text.length > MAX_PREVIEW
    ? `${text.slice(0, MAX_PREVIEW - 1)}…`
    : text;
}
