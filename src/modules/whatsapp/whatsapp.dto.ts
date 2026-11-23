import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const whatsAppSettingsSchema = z.object({
  phoneNumberId: z.string(),
  businessAccountId: z.string(),
  verifyToken: z.string(),
  hasAccessToken: z.boolean(),
  hasAppSecret: z.boolean(),
  hasPhoneNumberId: z.boolean(),
  hasBusinessAccountId: z.boolean(),
  hasVerifyToken: z.boolean(),
});

export const testConnectionSchema = z.object({
  displayPhoneNumber: z.string(),
  verifiedName: z.string(),
});

export const whatsAppErrorLogSchema = z.array(
  z.object({
    id: z.string(),
    source: z.enum([
      'webhook_signature',
      'webhook_processing',
      'test_connection',
      'conversation_turn_queue',
    ]),
    message: z.string(),
    createdAt: z.iso.datetime(),
  }),
);

export class WhatsAppSettingsDto extends createZodDto(whatsAppSettingsSchema) {}
export class TestConnectionDto extends createZodDto(testConnectionSchema) {}
export class WhatsAppErrorLogDto extends createZodDto(whatsAppErrorLogSchema) {}
