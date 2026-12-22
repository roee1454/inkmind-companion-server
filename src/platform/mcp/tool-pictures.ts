import { nameOfKey } from '../storage/media-file.rules.js';
import type { ObjectStorage } from '../storage/object-storage.js';
import { ToolContent } from './registration.tools.js';

/** What a model can look at; any other file is answered with a link. */
const SHOWN = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
/** All the pictures of one answer together: clients cut or refuse a bigger one, so the rest are links. */
const BUDGET_BYTES = 3 * 1024 * 1024;

/** Stored files as a tool result the model sees, each after its name; a link for what is no picture or does not fit. */
export async function pictures(
  storage: ObjectStorage,
  keys: readonly string[],
): Promise<ToolContent> {
  const content: ToolContent['content'] = [];
  let left = BUDGET_BYTES;
  for (const key of keys) {
    const name = nameOfKey(key);
    const file = await storage.get(key);
    if (!file) {
      content.push({ type: 'text', text: JSON.stringify({ name, missing: true }) });
    } else if (SHOWN.has(file.contentType) && file.body.length <= left) {
      left -= file.body.length;
      content.push(
        { type: 'text', text: JSON.stringify({ name }) },
        { type: 'image', data: file.body.toString('base64'), mimeType: file.contentType },
      );
    } else {
      content.push({
        type: 'text',
        text: JSON.stringify({ name, mime: file.contentType, link: await storage.signedUrl(key) }),
      });
    }
  }
  return new ToolContent(content.length ? content : [{ type: 'text', text: '[]' }]);
}
