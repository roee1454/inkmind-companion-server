/**
 * How a customer's file is referred to around the system: a storage key (`messages/...`), the API path of
 * its message (`/v1/messages/<id>/media`, receipts and appointment pictures), or the message id while its
 * file was still downloading (`message:<id>`, or the bare id).
 */
export type FileRef = { key: string } | { messageId: string };

const API_PATH = /^\/v1\/messages\/([^/]+)\/media$/;
const BARE_ID = /^[a-z0-9]{20,40}$/;

export function parseFileRef(ref: string): FileRef | null {
  if (ref.startsWith('messages/')) return { key: ref };
  const api = API_PATH.exec(ref)?.[1];
  if (api) return { messageId: api };
  if (ref.startsWith('message:')) return { messageId: ref.slice('message:'.length) };
  if (BARE_ID.test(ref)) return { messageId: ref };
  return null;
}

/** The strings of a JSON column that holds a list of references; anything else is no list. */
export function refList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
}
