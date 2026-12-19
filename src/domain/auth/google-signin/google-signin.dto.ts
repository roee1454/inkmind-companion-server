import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/** A PKCE S256 challenge or verifier: base64url, 43 to 128 characters (RFC 7636). */
const pkce = z.string().regex(/^[A-Za-z0-9_-]{43,128}$/, 'not a PKCE value');

export const googleStartSchema = z.object({
  /** base64url(SHA-256(verifier)). The app keeps the verifier and shows it only on exchange. */
  codeChallenge: pkce,
  /** Where the result goes: the web app's `/auth/google` page, or `inkmind-auth://google` for the phone apps, or `/v1/oauth/authorize/return` on the API when an AI app asks for access. */
  returnTo: z.enum(['web', 'app', 'oauth']).default('web'),
});

export const googleStartResultSchema = z.object({
  /** Google's consent page. The web app navigates to it; the phone apps open it in the system browser sheet. */
  url: z.url(),
});

export const googleExchangeSchema = z.object({
  /** The `code` the `/auth/google` page received. */
  code: z.string().min(16).max(128),
  codeVerifier: pkce,
});

export class GoogleStartDto extends createZodDto(googleStartSchema) {}
export class GoogleStartResultDto extends createZodDto(
  googleStartResultSchema,
) {}
export class GoogleExchangeDto extends createZodDto(googleExchangeSchema) {}
