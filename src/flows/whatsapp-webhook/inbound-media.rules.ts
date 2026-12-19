/**
 * Media classification: a document, or a caption that reads like a receipt, is a verification receipt; any other
 * file is an inspiration reference image. Staff can always flip it afterwards. The engine decides on its own
 * whether a file is a deposit proof (`TurnService.proof`); this is only the label staff see.
 */
export function determineMediaCategory(type: string, caption?: string): 'inspiration' | 'verification' | null {
  if (type === 'text') return null;
  return type === 'document' || isReceiptCaption(caption) ? 'verification' : 'inspiration';
}

function isReceiptCaption(caption?: string | null): boolean {
  return /קבלה|אסמכתא|אסמכתה|שילמתי|העברתי|תשלום|ביט|bit|paybox|פייבוקס/i.test(caption ?? '');
}

export type MediaFilingTarget = 'receipt' | 'reference';

/** What a customer's file is filed as on the appointment. A health declaration arrives only through the studio's form. */
export function mediaFilingTarget(category: 'inspiration' | 'verification' | null): MediaFilingTarget {
  return category === 'verification' ? 'receipt' : 'reference';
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

/**
 * WhatsApp announces a photo album with a message of its own (`album`, which the Cloud API cannot carry) and then
 * sends each picture as an ordinary image message. The announcement holds nothing for staff or the bot: it is
 * dropped, and the pictures themselves are grouped where the thread is drawn.
 */
export function isAlbumAnnouncement(message: { type: string; platformKind?: string | null }): boolean {
  return message.type === 'text' && message.platformKind === 'album';
}
