import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const connectResultSchema = z.object({
  /** Open it in the system browser: Google's consent screen. It ends at the API's callback, which sends the person back to the app. */
  authUrl: z.url(),
});

export const googleConnectionSchema = z.object({
  staffId: z.string(),
  staffName: z.string().nullable(),
  email: z.string().nullable(),
  picture: z.string().nullable(),
  connectedAt: z.iso.datetime(),
});

export const googleSyncResultSchema = z.object({
  ok: z.boolean(),
  syncStatus: z.enum(['synced', 'pending', 'push_failed']).nullable(),
});

export class ConnectResultDto extends createZodDto(connectResultSchema) {}
export class GoogleConnectionDto extends createZodDto(googleConnectionSchema) {}
export class GoogleSyncResultDto extends createZodDto(googleSyncResultSchema) {}
