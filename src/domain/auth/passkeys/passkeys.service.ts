import type { z } from 'zod';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type WebAuthnCredential,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import type { Env } from '../../../platform/config/env.schema.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import type { SessionDto } from '../auth.dto.js';
import { AuthService } from '../auth.service.js';
import type {
  PasskeyDto,
  PasskeyListDto,
  PasskeyLoginOptionsDto,
  passkeyLoginOptionsRequestSchema,
  PasskeyLoginVerifyDto,
  PasskeyRegisterOptionsDto,
  PasskeyRegisterVerifyDto,
} from './passkeys.dto.js';
import {
  PASSKEY_CHALLENGE_TTL_MS,
  counterLooksCloned,
  parseOrigins,
} from './passkeys.rules.js';

type Transports = NonNullable<WebAuthnCredential['transports']>;

const RP_NAME = 'INKMIND';

type CredentialRow = {
  id: string;
  deviceName: string;
  backedUp: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
};

const toPasskey = (row: CredentialRow): PasskeyDto => ({
  id: row.id,
  deviceName: row.deviceName,
  backedUp: row.backedUp,
  createdAt: row.createdAt.toISOString(),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
});

/**
 * Passkeys (WebAuthn) as one more way to reach a session. Registration needs a signed-in member; a sign-in ends in the same
 * `SessionDto` as a mailed code (`AuthService.signInStaff`). The server keeps the public key only.
 */
@Injectable()
export class PasskeysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /** The relying party, or a 503 while the deployment has not set it. */
  private rp(): { rpID: string; origins: string[] } {
    const rpID = this.config.get('WEBAUTHN_RP_ID', { infer: true });
    const origins = parseOrigins(
      this.config.get('WEBAUTHN_ORIGINS', { infer: true }),
    );
    if (!rpID || origins.length === 0)
      throw domainError('passkeys_not_configured');
    return { rpID, origins };
  }

  async registerOptions(user: AuthUser): Promise<PasskeyRegisterOptionsDto> {
    const { rpID } = this.rp();
    const staff = await this.prisma.staff.findUniqueOrThrow({
      where: { id: user.id },
      include: { passkeys: { where: { revokedAt: null } } },
    });
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID,
      userName: staff.email,
      userDisplayName: staff.name,
      userID: new TextEncoder().encode(staff.id),
      attestationType: 'none',
      excludeCredentials: staff.passkeys.map((p) => ({
        id: p.credentialId,
        transports: p.transports as Transports,
      })),
      authenticatorSelection: {
        // The key lives on this device (Face ID, fingerprint, screen lock), not in a security key, a phone over QR or a
        // password manager that would show its own picker.
        authenticatorAttachment: 'platform',
        residentKey: 'required',
        userVerification: 'required',
      },
    });
    await this.saveChallenge(options.challenge, 'register', staff.id);
    return { options: { ...options } };
  }

  async registerVerify(
    user: AuthUser,
    dto: PasskeyRegisterVerifyDto,
  ): Promise<PasskeyDto> {
    const { rpID, origins } = this.rp();
    const challenge = await this.latestRegisterChallenge(user.id);
    const verification = await verifyRegistrationResponse({
      response: dto.response as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
    }).catch(() => {
      throw domainError('passkey_invalid');
    });
    if (!verification.verified) throw domainError('passkey_invalid');
    const { credential, credentialBackedUp } = verification.registrationInfo;
    const row = await this.prisma.passkeyCredential.create({
      data: {
        staffId: user.id,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports ?? [],
        deviceName: dto.deviceName,
        backedUp: credentialBackedUp,
      },
    });
    return toPasskey(row);
  }

  async loginOptions(
    dto: z.infer<typeof passkeyLoginOptionsRequestSchema>,
  ): Promise<PasskeyLoginOptionsDto> {
    const { rpID } = this.rp();
    // Naming the credential this device made skips the account picker: the browser asks for the biometric at once. An
    // unknown or revoked id falls back to "any passkey".
    const known = dto.credentialId
      ? await this.prisma.passkeyCredential.findFirst({
          where: { credentialId: dto.credentialId, revokedAt: null },
        })
      : null;
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
      allowCredentials: known
        ? [
            {
              id: known.credentialId,
              transports: known.transports as Transports,
            },
          ]
        : undefined,
    });
    const id = await this.saveChallenge(options.challenge, 'login', null);
    return { challengeId: id, options: { ...options } };
  }

  async loginVerify(
    dto: PasskeyLoginVerifyDto,
    userAgent?: string,
  ): Promise<SessionDto> {
    const { rpID, origins } = this.rp();
    const challenge = await this.spendChallenge(dto.challengeId, 'login');
    const credential = await this.prisma.passkeyCredential.findUnique({
      where: { credentialId: dto.response.id },
    });
    if (!credential || credential.revokedAt)
      throw domainError('passkey_invalid');
    const verification = await verifyAuthenticationResponse({
      response: dto.response as unknown as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origins,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: credential.credentialId,
        publicKey: new Uint8Array(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports as Transports,
      },
    }).catch(() => {
      throw domainError('passkey_invalid');
    });
    if (!verification.verified) throw domainError('passkey_invalid');
    const { newCounter, credentialBackedUp } = verification.authenticationInfo;
    if (counterLooksCloned(credential.counter, newCounter))
      throw domainError('passkey_invalid');
    await this.prisma.passkeyCredential.update({
      where: { id: credential.id },
      data: {
        counter: newCounter,
        backedUp: credentialBackedUp,
        lastUsedAt: new Date(),
      },
    });
    return this.auth.signInStaff(credential.staffId, userAgent);
  }

  async list(user: AuthUser): Promise<PasskeyListDto> {
    const rows = await this.prisma.passkeyCredential.findMany({
      where: { staffId: user.id, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return { items: rows.map(toPasskey) };
  }

  async revoke(user: AuthUser, id: string): Promise<void> {
    const { count } = await this.prisma.passkeyCredential.updateMany({
      where: { id, staffId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) throw domainError('passkey_not_found');
  }

  private async saveChallenge(
    challenge: string,
    purpose: 'register' | 'login',
    staffId: string | null,
  ): Promise<string> {
    // Spent and stale challenges are cleaned up here, so no job is needed.
    await this.prisma.passkeyChallenge.deleteMany({
      where: { expiresAt: { lt: new Date() } },
    });
    const row = await this.prisma.passkeyChallenge.create({
      data: {
        challenge,
        purpose,
        staffId,
        expiresAt: new Date(Date.now() + PASSKEY_CHALLENGE_TTL_MS),
      },
    });
    return row.id;
  }

  /** The newest open registration challenge of this member, spent in the same step. */
  private async latestRegisterChallenge(staffId: string): Promise<string> {
    const row = await this.prisma.passkeyChallenge.findFirst({
      where: {
        staffId,
        purpose: 'register',
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!row) throw domainError('passkey_challenge_invalid');
    return this.spendChallenge(row.id, 'register');
  }

  /** Deletes the challenge and returns it; a second spend of the same id finds nothing. */
  private async spendChallenge(
    id: string,
    purpose: 'register' | 'login',
  ): Promise<string> {
    const row = await this.prisma.passkeyChallenge
      .delete({ where: { id } })
      .catch(() => null);
    if (!row || row.purpose !== purpose || row.expiresAt < new Date())
      throw domainError('passkey_challenge_invalid');
    return row.challenge;
  }
}
