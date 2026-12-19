import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { staffRoleSchema } from '../staff/staff.dto.js';

const phone = z.string().trim().min(9, 'נא להזין מספר טלפון תקין');

export const sessionStaffSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  role: staffRoleSchema,
  isAdmin: z.boolean(),
});

export const sessionSchema = z.object({
  accessToken: z.string(),
  /** Absent when the request carried `X-Client: web`: that client gets the refresh token as an `httpOnly` cookie. */
  refreshToken: z.string().optional(),
  /** Seconds until `accessToken` expires. */
  expiresIn: z.number().int(),
  staff: sessionStaffSchema,
});

export const bootstrapStatusSchema = z.object({ needsBootstrap: z.boolean() });

/** Web clients send an empty object: the cookie carries the token. */
export const refreshSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});
export const inviteVerifySchema = z.object({ token: z.string().min(1) });
export const inviteAcceptSchema = z.object({
  token: z.string().min(1),
  phone,
});

export const inviteVerifyResultSchema = z.object({
  valid: z.boolean(),
  reason: z.enum(['not_found', 'already_accepted', 'expired']).optional(),
  staff: z
    .object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      role: staffRoleSchema,
    })
    .optional(),
});

export class SessionStaffDto extends createZodDto(sessionStaffSchema) {}
export class SessionDto extends createZodDto(sessionSchema) {}
export class BootstrapStatusDto extends createZodDto(bootstrapStatusSchema) {}
export class RefreshDto extends createZodDto(refreshSchema) {}
export class InviteVerifyDto extends createZodDto(inviteVerifySchema) {}
export class InviteVerifyResultDto extends createZodDto(
  inviteVerifyResultSchema,
) {}
export class InviteAcceptDto extends createZodDto(inviteAcceptSchema) {}
