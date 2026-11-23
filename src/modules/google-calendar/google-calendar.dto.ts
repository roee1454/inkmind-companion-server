import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const googleSyncResultSchema = z.object({
  ok: z.boolean(),
  syncStatus: z.enum(['synced', 'pending', 'push_failed']).nullable(),
});

export class GoogleSyncResultDto extends createZodDto(googleSyncResultSchema) {}
