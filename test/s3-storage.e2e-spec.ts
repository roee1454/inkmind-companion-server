import { ConfigService } from '@nestjs/config';
import { validateEnv, type Env } from '../src/platform/config/env.schema.js';
import { S3ObjectStorage } from '../src/platform/storage/s3-object-storage.js';

/**
 * The real S3 client against RustFS. Runs when `RUN_S3_TESTS=1` (CI starts the S3 service for it; locally
 * `pnpm db:up` does). Everything else uses the in-memory storage.
 */
describe.runIf(process.env.RUN_S3_TESTS === '1')(
  'S3 object storage (RustFS)',
  () => {
    const env = validateEnv({ ...process.env, NODE_ENV: 'test' });
    const storage = new S3ObjectStorage({
      get: (key: keyof Env) => env[key],
    } as unknown as ConfigService<Env, true>);

    beforeAll(() => storage.onModuleInit());

    it('stores an object, serves it through a signed link, and deletes it', async () => {
      const key = `tests/${Date.now()}.txt`;
      await storage.put(key, Buffer.from('hello inkmind'), 'text/plain');

      const url = await storage.signedUrl(key, 60);
      expect(url).toContain('X-Amz-Signature=');
      const res = await fetch(url);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('hello inkmind');

      await storage.delete(key);
      expect((await fetch(url)).status).toBe(404);
    });

    it('a link without its signature does not work', async () => {
      const key = `tests/${Date.now()}-private.txt`;
      await storage.put(key, Buffer.from('private'), 'text/plain');
      const bare = (await storage.signedUrl(key)).split('?')[0]!;
      expect((await fetch(bare)).status).toBe(403);
      await storage.delete(key);
    });

    it('signs links for the public address when it differs from the one the API uses', async () => {
      const publicEnv = validateEnv({
        ...process.env,
        NODE_ENV: 'test',
        S3_PUBLIC_ENDPOINT: 'https://files.inkmind.test',
      });
      const behindProxy = new S3ObjectStorage({
        get: (key: keyof Env) => publicEnv[key],
      } as unknown as ConfigService<Env, true>);
      const url = new URL(await behindProxy.signedUrl('avatars/x.png', 60));
      expect(url.origin).toBe('https://files.inkmind.test');
      expect(url.searchParams.get('X-Amz-Signature')).toBeTruthy();
    });
  },
);
