import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { staffRoleSchema } from '../staff/staff.dto.js';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('נא להזין אימייל תקין'));
const loginCode = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'הקוד מורכב מ-6 ספרות');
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

export const bootstrapSchema = z.object({
  name: z.string().trim().min(1, 'שם מלא הוא שדה חובה'),
  email,
  phone,
  /** The code mailed by `POST /auth/bootstrap/code`; it proves the address. */
  code: loginCode,
});
export const codeRequestSchema = z.object({ email });
export const codeRequestedSchema = z.object({
  /** Seconds before another code can be requested for this address. */
  resendAfterSeconds: z.number().int(),
});
export const codeVerifySchema = z.object({ email, code: loginCode });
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
export class BootstrapDto extends createZodDto(bootstrapSchema) {}
export class CodeRequestDto extends createZodDto(codeRequestSchema) {}
export class CodeRequestedDto extends createZodDto(codeRequestedSchema) {}
export class CodeVerifyDto extends createZodDto(codeVerifySchema) {}
export class RefreshDto extends createZodDto(refreshSchema) {}
export class InviteVerifyDto extends createZodDto(inviteVerifySchema) {}
export class InviteVerifyResultDto extends createZodDto(
  inviteVerifyResultSchema,
) {}
export class InviteAcceptDto extends createZodDto(inviteAcceptSchema) {}
