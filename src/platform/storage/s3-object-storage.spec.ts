import type { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';
import { S3ObjectStorage } from './s3-object-storage.js';

const config = {
  get: (key: string) =>
    ({
      S3_BUCKET: 'inkmind',
      S3_REGION: 'us-east-1',
      S3_FORCE_PATH_STYLE: true,
      S3_ACCESS_KEY: 'key',
      S3_SECRET_KEY: 'secret',
      S3_ENDPOINT: 'http://localhost:9002',
      S3_PUBLIC_ENDPOINT: undefined,
    })[key],
} as unknown as ConfigService<Env, true>;

describe('S3ObjectStorage.signedUrl', () => {
  afterEach(() => vi.useRealTimers());

  it('gives the same link for a key within one window, so clients can cache what it points at', async () => {
    const storage = new S3ObjectStorage(config);
    vi.useFakeTimers({ now: new Date('2026-12-16T10:05:00Z') });
    const first = await storage.signedUrl('media/a.jpg');
    vi.setSystemTime(new Date('2026-12-16T10:55:00Z'));
    expect(await storage.signedUrl('media/a.jpg')).toBe(first);
    vi.setSystemTime(new Date('2026-12-16T11:00:00Z'));
    expect(await storage.signedUrl('media/a.jpg')).not.toBe(first);
  });

  it('keeps every link valid for at least the asked time', async () => {
    const storage = new S3ObjectStorage(config);
    vi.useFakeTimers({ now: new Date('2026-12-16T10:59:59Z') });
    const url = new URL(await storage.signedUrl('media/a.jpg', 3600));
    expect(url.searchParams.get('X-Amz-Date')).toBe('20261216T100000Z');
    expect(url.searchParams.get('X-Amz-Expires')).toBe('7200');
  });
});
