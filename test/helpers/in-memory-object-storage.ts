import { ObjectStorage } from '../../src/platform/storage/object-storage.js';

/** Object storage held in a Map, so e2e tests need no S3 service. */
export class InMemoryObjectStorage extends ObjectStorage {
  readonly objects = new Map<string, { body: Buffer; contentType: string }>();

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    this.objects.set(key, { body, contentType });
  }

  async get(
    key: string,
  ): Promise<{ body: Buffer; contentType: string } | null> {
    return this.objects.get(key) ?? null;
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }

  async signedUrl(key: string, ttlSeconds = 3600, downloadAs?: string): Promise<string> {
    const download = downloadAs ? `&download=${encodeURIComponent(downloadAs)}` : '';
    return `https://storage.test/${key}?expires=${ttlSeconds}${download}`;
  }
}
