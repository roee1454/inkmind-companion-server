import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const staffRoleSchema = z.enum(['owner', 'admin', 'staff']);

/**
 * What a member is told about (BC-110): `mine` only what concerns them, `system` every system notification and the
 * WhatsApp messages of their own customers, `everything` every customer's WhatsApp message too.
 */
export const notificationLevelSchema = z.enum(['mine', 'system', 'everything']);

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'שעה בפורמט HH:MM');

export const workWindowSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: time,
    endTime: time,
  })
  .refine((w) => w.startTime < w.endTime, {
    message: 'שעת הסיום חייבת להיות אחרי שעת ההתחלה',
    path: ['endTime'],
  });

export const staffSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  role: staffRoleSchema,
  active: z.boolean(),
  portfolioUrl: z.string().nullable(),
  bio: z.string().nullable(),
  /** A time-limited link; fetch the member again when it expires. */
  avatarUrl: z.string().nullable(),
  workHours: z.array(workWindowSchema),
  /** True while an invite was sent and not yet accepted. */
  invitePending: z.boolean(),
  inviteExpiresAt: z.iso.datetime().nullable(),
  /** True once the member signed in with Google; their account is then pinned (an admin can release it). */
  googleLinked: z.boolean(),
  /** False: no push reaches any of the member's devices. */
  notificationsEnabled: z.boolean(),
  notificationLevel: notificationLevelSchema,
  createdAt: z.iso.datetime(),
});

export const createStaffSchema = z.object({
  name: z.string().trim().min(2, 'השם חייב להכיל לפחות 2 תווים'),
  email: z.string().trim().toLowerCase().pipe(z.email('נא להזין אימייל תקין')),
  role: staffRoleSchema.default('staff'),
});

export const inviteResultSchema = z.object({
  /** The link the invitee opens. Shown once: only its hash is stored. */
  inviteUrl: z.string(),
  emailSent: z.boolean(),
});

export const createStaffResultSchema = inviteResultSchema.extend({
  staff: staffSchema,
});

/** No `email`: it is the sign-in identity, so it does not change after the account exists (BC-018). */
export const updateStaffSchema = z.object({
  name: z.string().trim().min(2, 'השם חייב להכיל לפחות 2 תווים').optional(),
  phone: z
    .string()
    .trim()
    .min(9, 'מספר טלפון חייב להכיל לפחות 9 ספרות')
    .optional(),
  /** Admins only. */
  role: staffRoleSchema.optional(),
  /** Admins only. An inactive member cannot sign in. */
  active: z.boolean().optional(),
  /** Required for every member (an empty link is an onboarding gap), so it can be replaced but not cleared. */
  portfolioUrl: z
    .string()
    .trim()
    .min(3, 'קישור לתיק עבודות או אינסטגרם')
    .optional(),
  bio: z.string().trim().nullable().optional(),
  workHours: z
    .array(workWindowSchema)
    .min(1, 'חובה להגדיר לפחות יום עבודה אחד פעיל')
    .optional(),
  /** The member's own choice; an admin may set it for them. */
  notificationsEnabled: z.boolean().optional(),
  notificationLevel: notificationLevelSchema.optional(),
});

export class StaffDto extends createZodDto(staffSchema) {}
export class CreateStaffDto extends createZodDto(createStaffSchema) {}
export class CreateStaffResultDto extends createZodDto(
  createStaffResultSchema,
) {}
export class InviteResultDto extends createZodDto(inviteResultSchema) {}
export class UpdateStaffDto extends createZodDto(updateStaffSchema) {}
