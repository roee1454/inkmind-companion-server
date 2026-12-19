import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * Request bodies of the emailed-code sign-in. The routes are switched off (see `docs/runbooks/restore-email-code-sign-in.md`),
 * so nothing imports this file today.
 */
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

export class BootstrapDto extends createZodDto(bootstrapSchema) {}
export class CodeRequestDto extends createZodDto(codeRequestSchema) {}
export class CodeRequestedDto extends createZodDto(codeRequestedSchema) {}
export class CodeVerifyDto extends createZodDto(codeVerifySchema) {}
