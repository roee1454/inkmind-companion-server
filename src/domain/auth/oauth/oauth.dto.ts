import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { mcpAccessSchema } from '../access-tokens/access-tokens.dto.js';

/** RFC 7591: a client announces its name and where codes may be sent. Other fields it sends are ignored. */
export const registerClientSchema = z.object({
  client_name: z.string().trim().min(1).max(60).optional(),
  redirect_uris: z.array(z.string().max(500)).min(1).max(10),
});

/** What a client sends to start: the query of `GET /oauth/authorize` (RFC 6749 + PKCE, RFC 7636). */
export const authorizeParamsSchema = z.object({
  client_id: z.string().min(1).max(200),
  redirect_uri: z.string().min(1).max(500),
  code_challenge: z.string().min(43).max(128),
  code_challenge_method: z.literal('S256'),
  state: z.string().max(2000).optional(),
});

/** The member's answer on the consent screen. The client cannot ask for an access; only the member picks it. */
export const approveSchema = authorizeParamsSchema.extend({
  access: mcpAccessSchema.default('read'),
});

export const tokenRequestSchema = z.object({
  grant_type: z.literal('authorization_code'),
  code: z.string().min(1).max(200),
  redirect_uri: z.string().min(1).max(500),
  client_id: z.string().min(1).max(200),
  code_verifier: z.string().min(43).max(128),
});

export const approveResultSchema = z.object({
  /** Where to send the browser: the client's redirect URI with `code` (and `state`) added. */
  redirectUrl: z.string(),
});

export class RegisterClientDto extends createZodDto(registerClientSchema) {}
export class ApproveDto extends createZodDto(approveSchema) {}
export class ApproveResultDto extends createZodDto(approveResultSchema) {}
export type AuthorizeParams = z.infer<typeof authorizeParamsSchema>;
export type Approval = z.infer<typeof approveSchema>;
export type TokenRequest = z.infer<typeof tokenRequestSchema>;
