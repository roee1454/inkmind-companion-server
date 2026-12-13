import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const DEV_RESET_SCOPES = [
  'conversations',
  'customers',
  'appointments',
  'projects',
  'payments',
] as const;

export const devToolsStatusSchema = z.object({ enabled: z.boolean() });

export const devResetInputSchema = z.object({
  scope: z.enum(DEV_RESET_SCOPES),
});

export const devResetResultSchema = z.object({
  scope: z.enum(DEV_RESET_SCOPES),
  /** Rows removed per table, so the app can say what the reset did. */
  deleted: z.record(z.string(), z.number().int()),
});

export type DevResetScope = (typeof DEV_RESET_SCOPES)[number];

export class DevToolsStatusDto extends createZodDto(devToolsStatusSchema) {}
export class DevResetInputDto extends createZodDto(devResetInputSchema) {}
export class DevResetResultDto extends createZodDto(devResetResultSchema) {}
