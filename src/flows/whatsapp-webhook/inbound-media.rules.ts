import type { ConversationState } from '../../generated/prisma/enums.js';

/**
 * Media classification: the funnel state is the primary signal. In AWAIT_PAYMENT (or for a document, or
 * a caption that reads like a receipt) it is a verification receipt; in the intake stages it is an
 * inspiration reference image. Staff can always flip it afterwards.
 */
export function determineMediaCategory(
  type: string,
  state?: ConversationState | string,
  caption?: string,
): 'inspiration' | 'verification' | null {
  if (type === 'text') return null;
  const looksLikeReceipt = type === 'document' || isReceiptCaption(caption);
  if (looksLikeReceipt || (state || 'NEW') === 'AWAIT_PAYMENT') {
    return 'verification';
  }
  return 'inspiration';
}

function isReceiptCaption(caption?: string | null): boolean {
  return /קבלה|אסמכתא|אסמכתה|שילמתי|העברתי|תשלום|ביט|bit|paybox|פייבוקס/i.test(
    caption ?? '',
  );
}

export type MediaFilingTarget = 'receipt' | 'health_declaration' | 'reference';

/**
 * What a customer's file is filed as on the appointment. While the health declaration is awaited a
 * photo or document may be the signed form, so it is filed as one for staff to check; it never marks
 * the declaration signed. A voice note, sticker or video is never a declaration.
 */
export function mediaFilingTarget(input: {
  type: string;
  state: ConversationState | string;
  category: 'inspiration' | 'verification' | null;
  caption?: string | null;
}): MediaFilingTarget {
  if (
    input.state === 'AWAIT_HEALTH_NOTICE' &&
    (input.type === 'image' || input.type === 'document') &&
    !isReceiptCaption(input.caption)
  )
    return 'health_declaration';
  return input.category === 'verification' ? 'receipt' : 'reference';
}

export function unixSecondsToDate(timestamp: string): Date {
  const seconds = Number(timestamp);
  return Number.isFinite(seconds) ? new Date(seconds * 1000) : new Date();
}

export function extensionFor(mime: string): string {
  const base = mime.split(';')[0]?.trim() ?? '';
  const map: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'video/mp4': '.mp4',
    'audio/ogg': '.ogg',
    'audio/mpeg': '.mp3',
    'audio/mp4': '.m4a',
    'application/pdf': '.pdf',
  };
  return map[base] ?? '';
}

const NAME_INTRODUCTION =
  /(?:(?:קוראים לי|שמי|נעים להכיר,?\s*אני)\s+)([א-תA-Za-z]{2,20}(?:\s+[א-תA-Za-z]{2,20})?)/;

/** A name the customer introduced themselves with ("קוראים לי דנה"), or null. Deterministic: no model guesses. */
export function extractIntroducedName(text: string): string | null {
  return text.match(NAME_INTRODUCTION)?.[1] ?? null;
}

/** What staff read in the notification for a message that has no text. */
export function notificationPreview(type: string, body: string): string {
  if (body) return body;
  if (type === 'image') return '📷 תמונה';
  if (type === 'audio') return '🎵 הודעה קולית';
  if (type === 'document') return '📄 מסמך';
  return 'קובץ מדיה';
}
