import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PushPlatform } from '../../../generated/prisma/enums.js';

export const registerDeviceSchema = z
  .object({
    platform: z.enum(PushPlatform),
    /** Web Push: the subscription endpoint URL. APNs: the device token. FCM: the registration token. */
    token: z.string().trim().min(1),
    /** Web Push only: the subscription's `keys.p256dh`. */
    p256dh: z.string().min(1).optional(),
    /** Web Push only: the subscription's `keys.auth`. */
    auth: z.string().min(1).optional(),
    userAgent: z.string().max(300).optional(),
  })
  .superRefine((device, ctx) => {
    if (device.platform !== 'web_push') return;
    if (!z.url().safeParse(device.token).success)
      ctx.addIssue({
        code: 'custom',
        path: ['token'],
        message: 'כתובת ה-endpoint אינה תקינה',
      });
    if (!device.p256dh)
      ctx.addIssue({
        code: 'custom',
        path: ['p256dh'],
        message: 'חסר מפתח p256dh',
      });
    if (!device.auth)
      ctx.addIssue({
        code: 'custom',
        path: ['auth'],
        message: 'חסר מפתח auth',
      });
  });

export const deviceSchema = z.object({ id: z.string() });
export const vapidKeySchema = z.object({ publicKey: z.string().nullable() });
export const testPushResultSchema = z.object({ sent: z.number().int() });

export class RegisterDeviceDto extends createZodDto(registerDeviceSchema) {}
export class DeviceDto extends createZodDto(deviceSchema) {}
export class VapidKeyDto extends createZodDto(vapidKeySchema) {}
export class TestPushResultDto extends createZodDto(testPushResultSchema) {}
