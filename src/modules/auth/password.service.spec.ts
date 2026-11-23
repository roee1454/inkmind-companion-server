import bcrypt from 'bcryptjs';
import { PasswordService } from './password.service.js';

describe('PasswordService', () => {
  const service = new PasswordService();

  it('hashes with argon2id and verifies the right password only', async () => {
    const hash = await service.hash('correct-horse');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await service.verify(hash, 'correct-horse')).toEqual({
      ok: true,
      needsRehash: false,
    });
    expect(await service.verify(hash, 'wrong')).toEqual({
      ok: false,
      needsRehash: false,
    });
  });

  it('verifies a PocketBase bcrypt hash and asks for a rehash only on success', async () => {
    const legacy = await bcrypt.hash('old-password', 4);
    expect(await service.verify(legacy, 'old-password')).toEqual({
      ok: true,
      needsRehash: true,
    });
    expect(await service.verify(legacy, 'nope')).toEqual({
      ok: false,
      needsRehash: false,
    });
  });

  it('treats a malformed hash as a failed check instead of throwing', async () => {
    expect(await service.verify('not-a-hash', 'x')).toEqual({
      ok: false,
      needsRehash: false,
    });
  });

  it('reuses one dummy hash', async () => {
    expect(await service.dummyHash()).toBe(await service.dummyHash());
  });
});
