import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { staffRoleSchema } from '../staff/staff.dto.js';

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('נא להזין אימייל תקין'));
export const passwordSchema = z
  .string()
  .min(8, 'הסיסמה חייבת להכיל לפחות 8 תווים')
  .max(200);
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
  password: passwordSchema,
});

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(200),
});
/** Web clients send an empty object: the cookie carries the token. */
export const refreshSchema = z.object({
  refreshToken: z.string().min(1).optional(),
});
export const passwordResetRequestSchema = z.object({ email });
export const passwordResetConfirmSchema = z.object({
  token: z.string().min(1),
  password: passwordSchema,
});
export const inviteVerifySchema = z.object({ token: z.string().min(1) });
export const inviteAcceptSchema = z.object({
  token: z.string().min(1),
  password: passwordSchema,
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
export class LoginDto extends createZodDto(loginSchema) {}
export class RefreshDto extends createZodDto(refreshSchema) {}
export class PasswordResetRequestDto extends createZodDto(
  passwordResetRequestSchema,
) {}
export class PasswordResetConfirmDto extends createZodDto(
  passwordResetConfirmSchema,
) {}
export class InviteVerifyDto extends createZodDto(inviteVerifySchema) {}
export class InviteVerifyResultDto extends createZodDto(
  inviteVerifyResultSchema,
) {}
export class InviteAcceptDto extends createZodDto(inviteAcceptSchema) {}
