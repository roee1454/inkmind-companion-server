/**
 * Where uploaded files live. The app depends on this, not on S3, so tests use an in-memory
 * implementation and the real one can be swapped without touching modules.
 */
export abstract class ObjectStorage {
  abstract put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** The object's bytes, or `null` when the key does not exist. */
  abstract get(
    key: string,
  ): Promise<{ body: Buffer; contentType: string } | null>;
  abstract delete(key: string): Promise<void>;
  /**
   * A time-limited GET link. The object stays private; the link is the only way to read it. With `downloadAs` the
   * browser saves the file under that name instead of showing it.
   */
  abstract signedUrl(key: string, ttlSeconds?: number, downloadAs?: string): Promise<string>;
}

export const DEFAULT_SIGNED_URL_TTL_SECONDS = 60 * 60;
