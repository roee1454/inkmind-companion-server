import { MAX_IMAGE_BYTES, validateImageUpload } from './image-upload.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
  Buffer.from('JFIF\0\x01\x01\0\0\x01\0\x01\0\0'),
  Buffer.alloc(32),
]);
const WEBP = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.from([0x24, 0, 0, 0]),
  Buffer.from('WEBPVP8 '),
  Buffer.alloc(32),
]);

describe('validateImageUpload', () => {
  it.each([
    ['png', PNG, 'image/png'],
    ['jpg', JPEG, 'image/jpeg'],
    ['webp', WEBP, 'image/webp'],
  ])(
    'accepts %s and keys it by content hash',
    async (extension, buffer, contentType) => {
      const image = await validateImageUpload({ buffer }, 'logos');
      expect(image.contentType).toBe(contentType);
      expect(image.key).toMatch(
        new RegExp(`^logos/[0-9a-f]{32}\\.${extension}$`),
      );
      expect((await validateImageUpload({ buffer }, 'logos')).key).toBe(
        image.key,
      );
    },
  );

  it('refuses SVG, text, other file types and empty uploads, whatever they claim to be', async () => {
    for (const buffer of [
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      Buffer.from('hello'),
      Buffer.from('%PDF-1.7 ...'),
    ]) {
      await expect(validateImageUpload({ buffer }, 'x')).rejects.toMatchObject({
        status: 415,
      });
    }
    await expect(
      validateImageUpload({ buffer: Buffer.alloc(0) }, 'x'),
    ).rejects.toMatchObject({ status: 400 });
    await expect(validateImageUpload(undefined, 'x')).rejects.toMatchObject({
      status: 400,
    });
  });

  it('refuses files over 5 MB before looking inside them', async () => {
    await expect(
      validateImageUpload(
        { buffer: Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]) },
        'x',
      ),
    ).rejects.toMatchObject({ status: 413 });
  });
});
