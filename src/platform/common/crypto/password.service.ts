import { Injectable } from '@nestjs/common';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import bcrypt from 'bcryptjs';

export interface PasswordCheck {
  ok: boolean;
  /** True when the password is right but the stored hash is a legacy one that should be replaced. */
  needsRehash: boolean;
}

/**
 * Argon2id for new hashes. Hashes migrated from PocketBase are bcrypt (`$2…`); they still verify,
 * and `needsRehash` tells the caller to upgrade them on the user's next successful login.
 */
@Injectable()
export class PasswordService {
  private dummy?: Promise<string>;

  hash(password: string): Promise<string> {
    return argon2Hash(password);
  }

  async verify(storedHash: string, password: string): Promise<PasswordCheck> {
    if (storedHash.startsWith('$2')) {
      const ok = await bcrypt.compare(password, storedHash).catch(() => false);
      return { ok, needsRehash: ok };
    }
    const ok = await argon2Verify(storedHash, password).catch(() => false);
    return { ok, needsRehash: false };
  }

  /** A hash to verify against when the account does not exist, so response time does not reveal it. */
  dummyHash(): Promise<string> {
    this.dummy ??= this.hash('not-a-real-password');
    return this.dummy;
  }
}
