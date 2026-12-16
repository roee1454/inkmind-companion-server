/** What the app shows about a stored file before it downloads it. */
export interface MediaFacts {
  mime: string;
  name: string;
  bytes: number;
  /** Pixels as the picture is shown (EXIF rotation applied); null for anything that is not a picture we can read. */
  width: number | null;
  height: number | null;
}

/** The largest file staff can send; WhatsApp takes documents up to 100 MB, but the API holds a file in memory. */
export const ATTACHMENT_MAX_BYTES = 25 * 1024 * 1024;

/** WhatsApp's own limits: a bigger picture or video still goes, as a document, so it keeps its full quality. */
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const VIDEO_MAX_BYTES = 16 * 1024 * 1024;
const WHATSAPP_IMAGES = new Set(['image/jpeg', 'image/png']);
const WHATSAPP_VIDEOS = new Set(['video/mp4', 'video/3gpp']);

export type OutgoingKind = 'image' | 'video' | 'document';

/** How a file staff attach goes out on WhatsApp: a JPEG or PNG as a picture, MP4 as a video, anything else as a file. */
export function outgoingKind(mime: string, bytes: number): OutgoingKind {
  if (WHATSAPP_IMAGES.has(mime) && bytes <= IMAGE_MAX_BYTES) return 'image';
  if (WHATSAPP_VIDEOS.has(mime) && bytes <= VIDEO_MAX_BYTES) return 'video';
  return 'document';
}

/**
 * A file name safe as the last part of a storage key and readable in WhatsApp: no folders, no control characters,
 * at most 120 characters with the extension kept. Hebrew stays as it is.
 */
export function safeFileName(name: string | null | undefined, fallback = 'file'): string {
  const base = (name ?? '').split(/[\\/]/).pop() ?? '';
  // oxlint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f"<>|*?:]/g, '').replace(/\s+/g, ' ').trim();
  const usable = clean && clean !== '.' && clean !== '..' ? clean : fallback;
  if (usable.length <= 120) return usable;
  const dot = usable.lastIndexOf('.');
  const ext = dot > 0 && usable.length - dot <= 10 ? usable.slice(dot) : '';
  return usable.slice(0, 120 - ext.length) + ext;
}

/** The file name a key was stored under (`messages/<id>/<name>`). */
export function nameOfKey(key: string): string {
  return key.split('/').pop() ?? key;
}

/** Width and height of a JPEG, PNG, GIF or WebP from its first bytes; null for anything else or a damaged file. */
export function pictureSize(buf: Buffer): { width: number; height: number } | null {
  try {
    if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
      return positive(buf.readUInt32BE(16), buf.readUInt32BE(20));
    }
    if (buf.length >= 10 && buf.toString('ascii', 0, 3) === 'GIF') {
      return positive(buf.readUInt16LE(6), buf.readUInt16LE(8));
    }
    if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      return webpSize(buf);
    }
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) return jpegSize(buf);
  } catch {
    return null;
  }
  return null;
}

function positive(width: number, height: number) {
  return width > 0 && height > 0 ? { width, height } : null;
}

function webpSize(buf: Buffer) {
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') return positive(buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff);
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return positive((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
  }
  if (chunk === 'VP8X') return positive(buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1);
  return null;
}

/** Walks the JPEG segments to the frame header; an EXIF rotation of 90 or 270 degrees swaps the sides. */
function jpegSize(buf: Buffer) {
  let offset = 2;
  let turned = false;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) return null;
    const marker = buf[offset + 1]!;
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    const length = buf.readUInt16BE(offset + 2);
    if (marker === 0xe1 && buf.toString('ascii', offset + 4, offset + 8) === 'Exif') {
      const orientation = exifOrientation(buf, offset + 10, offset + 2 + length);
      turned = orientation !== null && orientation >= 5 && orientation <= 8;
    }
    // SOF0-SOF15, except DHT (C4), JPG (C8) and DAC (CC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = buf.readUInt16BE(offset + 5);
      const width = buf.readUInt16BE(offset + 7);
      return turned ? positive(height, width) : positive(width, height);
    }
    offset += 2 + length;
  }
  return null;
}

function exifOrientation(buf: Buffer, tiff: number, end: number): number | null {
  if (tiff + 8 > end) return null;
  const little = buf.toString('ascii', tiff, tiff + 2) === 'II';
  const u16 = (at: number) => (little ? buf.readUInt16LE(at) : buf.readUInt16BE(at));
  const u32 = (at: number) => (little ? buf.readUInt32LE(at) : buf.readUInt32BE(at));
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return null;
  const entries = u16(ifd);
  for (let i = 0; i < entries; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return null;
    if (u16(entry) === 0x0112) return u16(entry + 8);
  }
  return null;
}

/** Everything the app needs to draw a file's bubble before it loads the file. */
export function mediaFacts(buf: Buffer, mime: string, name: string): MediaFacts {
  const size = mime.startsWith('image/') ? pictureSize(buf) : null;
  return { mime, name, bytes: buf.length, width: size?.width ?? null, height: size?.height ?? null };
}
