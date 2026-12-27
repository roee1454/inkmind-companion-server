import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  NotificationKind,
  NotificationType,
} from '../../generated/prisma/enums.js';

export const notificationSchema = z.object({
  id: z.string(),
  title: z.string(),
  message: z.string(),
  type: z.enum(NotificationType),
  kind: z.enum(NotificationKind),
  read: z.boolean(),
  /** An app route, e.g. `/conversations/abc`. */
  link: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export const notificationListSchema = z.object({
  items: z.array(notificationSchema),
  nextCursor: z.string().nullable(),
});

export const notificationsQuerySchema = z.object({
  kind: z.enum(NotificationKind).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  cursor: z.string().optional(),
  /**
   * For a device that raises its own alerts from this list (the Android app has no push service): nothing comes back
   * while the member's notifications are off, and no customer messages of a conversation they muted.
   */
  alerting: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export const unreadCountQuerySchema = z.object({
  kind: z.enum(NotificationKind).optional(),
});
export const unreadCountSchema = z.object({ count: z.number().int() });

/**
 * Which notifications an action applies to: some by id, all of one kind, or everything. Exactly one
 * of the three must be given, so an empty body can never clear or read everything by accident.
 */
export const notificationSelectorSchema = z
  .object({
    ids: z.array(z.string()).min(1).max(500).optional(),
    kind: z.enum(NotificationKind).optional(),
    all: z.literal(true).optional(),
  })
  .refine(
    (s) => [s.ids, s.kind, s.all].filter((v) => v !== undefined).length === 1,
    { message: 'יש לבחור בדיוק אחד מבין ids, kind או all' },
  );

export const affectedSchema = z.object({ affected: z.number().int() });

export class NotificationDto extends createZodDto(notificationSchema) {}
export class NotificationListDto extends createZodDto(notificationListSchema) {}
export class NotificationsQueryDto extends createZodDto(
  notificationsQuerySchema,
) {}
export class UnreadCountQueryDto extends createZodDto(unreadCountQuerySchema) {}
export class UnreadCountDto extends createZodDto(unreadCountSchema) {}
export class NotificationSelectorDto extends createZodDto(
  notificationSelectorSchema,
) {}
export class AffectedDto extends createZodDto(affectedSchema) {}
