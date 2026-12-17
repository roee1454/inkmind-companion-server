import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** A WebAuthn response as the platform produced it. `@simplewebauthn/server` checks its structure while verifying. */
const webauthnResponse = z.looseObject({
  id: z.string().min(1),
  rawId: z.string().min(1),
  type: z.literal('public-key'),
  response: z.record(z.string(), z.unknown()),
});

/** Options for `navigator.credentials.create/get` (JSON form), passed to the platform untouched. */
const options = z.record(z.string(), z.unknown());

export const passkeyRegisterOptionsSchema = z.object({ options });
export const passkeyRegisterVerifySchema = z.object({
  response: webauthnResponse,
  /** Shown in the list, e.g. "iPhone של דנה". */
  deviceName: z.string().trim().min(1).max(60),
});
export const passkeyLoginOptionsRequestSchema = z.object({
  /** The passkey this device created, kept by the app. With it the device goes straight to Face ID or the fingerprint. */
  credentialId: z.string().min(1).optional(),
});
export const passkeyLoginOptionsSchema = z.object({
  /** Sent back with the signed response; it names the one-time challenge. */
  challengeId: z.string(),
  options,
});
export const passkeyLoginVerifySchema = z.object({
  challengeId: z.string().min(1),
  response: webauthnResponse,
});
export const passkeySchema = z.object({
  id: z.string(),
  deviceName: z.string(),
  backedUp: z.boolean(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime().nullable(),
});
export const passkeyListSchema = z.object({ items: z.array(passkeySchema) });

export class PasskeyRegisterOptionsDto extends createZodDto(
  passkeyRegisterOptionsSchema,
) {}
export class PasskeyRegisterVerifyDto extends createZodDto(
  passkeyRegisterVerifySchema,
) {}
export class PasskeyLoginOptionsRequestDto extends createZodDto(
  passkeyLoginOptionsRequestSchema,
) {}
export class PasskeyLoginOptionsDto extends createZodDto(
  passkeyLoginOptionsSchema,
) {}
export class PasskeyLoginVerifyDto extends createZodDto(
  passkeyLoginVerifySchema,
) {}
export class PasskeyDto extends createZodDto(passkeySchema) {}
export class PasskeyListDto extends createZodDto(passkeyListSchema) {}
