import { createHash } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { domainError } from '../../common/errors/domain-error.js';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

export interface ValidImage {
  buffer: Buffer;
  contentType: string;
  /** `<prefix>/<hash>.<ext>`: the same bytes always map to the same key, so a re-upload overwrites itself. */
  key: string;
}

/**
 * Accepts PNG, JPEG and WebP up to 5 MB. The type comes from the file's own bytes, never from the
 * client's header or file name; SVG is refused because it can carry scripts.
 */
export async function validateImageUpload(
  file: { buffer: Buffer } | undefined,
  prefix: string,
): Promise<ValidImage> {
  if (!file?.buffer?.length)
    throw domainError(400, 'file_required', 'לא נבחר קובץ.');
  if (file.buffer.length > MAX_IMAGE_BYTES)
    throw domainError(413, 'file_too_large', 'הקובץ גדול מדי (עד 5MB).');
  const detected = await fileTypeFromBuffer(file.buffer);
  const extension = detected ? EXTENSIONS[detected.mime] : undefined;
  if (!detected || !extension)
    throw domainError(
      415,
      'unsupported_image',
      'ניתן להעלות תמונות PNG, JPEG או WebP בלבד.',
    );
  const hash = createHash('sha256')
    .update(file.buffer)
    .digest('hex')
    .slice(0, 32);
  return {
    buffer: file.buffer,
    contentType: detected.mime,
    key: `${prefix}/${hash}.${extension}`,
  };
}
