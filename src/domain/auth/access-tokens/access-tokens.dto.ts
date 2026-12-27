import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * What a client holding the token may do: look at the studio, or act as the member who owns the token (every action
 * the member has in the app, real WhatsApp messages included).
 */
export const mcpAccessSchema = z.enum(['read', 'staff']);

export const accessTokenSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** The first characters of the token, to tell tokens apart in a list. */
  prefix: z.string(),
  access: mcpAccessSchema,
  expiresAt: z.iso.datetime().nullable(),
  lastUsedAt: z.iso.datetime().nullable(),
  revokedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});

export const createAccessTokenSchema = z.object({
  name: z.string().trim().min(1, 'נא לתת שם לטוקן').max(80),
  /** Days until it stops working; omitted, it does not expire. */
  expiresInDays: z.number().int().min(1).max(365).optional(),
  /** Acting for the member is always asked for by name; omitted, the token only looks. */
  access: mcpAccessSchema.default('read'),
});

/** The only response that carries the token itself: it is shown once and never stored. */
export const createdAccessTokenSchema = accessTokenSchema.extend({
  token: z.string(),
});

export class AccessTokenDto extends createZodDto(accessTokenSchema) {}
export class CreateAccessTokenDto extends createZodDto(
  createAccessTokenSchema,
) {}
export class CreatedAccessTokenDto extends createZodDto(
  createdAccessTokenSchema,
) {}
