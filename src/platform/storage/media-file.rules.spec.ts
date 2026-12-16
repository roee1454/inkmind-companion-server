import { describe, expect, it } from 'vitest';
import { mediaFacts, nameOfKey, outgoingKind, pictureSize, safeFileName } from './media-file.rules.js';

function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(33);
  b.writeUInt32BE(0x89504e47, 0);
  b.writeUInt32BE(0x0d0a1a0a, 4);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'ascii');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

/** SOI, an optional EXIF segment with an orientation, then a baseline frame header. */
function jpeg(width: number, height: number, orientation?: number): Buffer {
  const parts: Buffer[] = [Buffer.from([0xff, 0xd8])];
  if (orientation !== undefined) {
    const tiff = Buffer.alloc(8 + 2 + 12 + 4);
    tiff.write('MM', 0, 'ascii');
    tiff.writeUInt16BE(42, 2);
    tiff.writeUInt32BE(8, 4);
    tiff.writeUInt16BE(1, 8);
    tiff.writeUInt16BE(0x0112, 10);
    tiff.writeUInt16BE(3, 12);
    tiff.writeUInt32BE(1, 14);
    tiff.writeUInt16BE(orientation, 18);
    const body = Buffer.concat([Buffer.from('Exif\0\0', 'binary'), tiff]);
    const head = Buffer.from([0xff, 0xe1, 0, 0]);
    head.writeUInt16BE(body.length + 2, 2);
    parts.push(head, body);
  }
  const sof = Buffer.from([0xff, 0xc0, 0, 17, 8, 0, 0, 0, 0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  parts.push(sof, Buffer.from([0xff, 0xd9]));
  return Buffer.concat(parts);
}

describe('pictureSize', () => {
  it('reads a PNG', () => {
    expect(pictureSize(png(640, 480))).toEqual({ width: 640, height: 480 });
  });

  it('reads a JPEG, and swaps the sides when EXIF turns it a quarter', () => {
    expect(pictureSize(jpeg(4032, 3024))).toEqual({ width: 4032, height: 3024 });
    expect(pictureSize(jpeg(4032, 3024, 1))).toEqual({ width: 4032, height: 3024 });
    expect(pictureSize(jpeg(4032, 3024, 6))).toEqual({ width: 3024, height: 4032 });
  });

  it('reads a GIF', () => {
    const gif = Buffer.from('GIF89a\x10\x00\x20\x00', 'binary');
    expect(pictureSize(gif)).toEqual({ width: 16, height: 32 });
  });

  it('answers null for anything else or a cut file', () => {
    expect(pictureSize(Buffer.from('%PDF-1.7'))).toBeNull();
    expect(pictureSize(jpeg(100, 100).subarray(0, 6))).toBeNull();
    expect(pictureSize(Buffer.alloc(0))).toBeNull();
  });
});

describe('outgoingKind', () => {
  it('sends JPEG and PNG as a picture and MP4 as a video, within WhatsApp limits', () => {
    expect(outgoingKind('image/jpeg', 1000)).toBe('image');
    expect(outgoingKind('image/png', 5 * 1024 * 1024)).toBe('image');
    expect(outgoingKind('video/mp4', 1000)).toBe('video');
  });

  it('sends a bigger picture, another picture type or anything else as a file', () => {
    expect(outgoingKind('image/jpeg', 5 * 1024 * 1024 + 1)).toBe('document');
    expect(outgoingKind('image/heic', 1000)).toBe('document');
    expect(outgoingKind('video/mp4', 17 * 1024 * 1024)).toBe('document');
    expect(outgoingKind('application/pdf', 1000)).toBe('document');
    expect(outgoingKind('audio/mpeg', 1000)).toBe('document');
  });
});

describe('safeFileName', () => {
  it('keeps a Hebrew name, drops folders and characters a key or WhatsApp cannot take', () => {
    expect(safeFileName('הדמיה סופית.pdf')).toBe('הדמיה סופית.pdf');
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('C:\\Users\\a\\b"c?.png')).toBe('bc.png');
  });

  it('falls back when nothing usable is left, and shortens a long name keeping the extension', () => {
    expect(safeFileName('', 'file.jpg')).toBe('file.jpg');
    expect(safeFileName(undefined, 'x')).toBe('x');
    expect(safeFileName('..')).toBe('file');
    const long = safeFileName(`${'א'.repeat(300)}.jpeg`);
    expect(long).toHaveLength(120);
    expect(long.endsWith('.jpeg')).toBe(true);
  });
});

describe('names and types of stored files', () => {
  it('takes the name from the key', () => {
    expect(nameOfKey('messages/wamid.X/123.jpg')).toBe('123.jpg');
  });

  it('describes a picture with its size and a file without one', () => {
    expect(mediaFacts(png(10, 20), 'image/png', 'a.png')).toEqual({ mime: 'image/png', name: 'a.png', bytes: 33, width: 10, height: 20 });
    expect(mediaFacts(Buffer.from('%PDF'), 'application/pdf', 'a.pdf')).toEqual({ mime: 'application/pdf', name: 'a.pdf', bytes: 4, width: null, height: null });
  });
});
