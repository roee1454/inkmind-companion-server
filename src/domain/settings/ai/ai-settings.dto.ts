import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const aiSettingsSchema = z.object({
  aiEnabled: z.boolean(),
  temperature: z.number(),
  /** null means the system default. */
  maxTokens: z.number().int().nullable(),
  systemInstructions: z.string().nullable(),
});

export const updateAiSettingsSchema = z.object({
  aiEnabled: z.boolean().optional(),
  temperature: z.number().min(0).max(2).optional(),
  maxTokens: z.number().int().min(1).max(200_000).nullable().optional(),
  systemInstructions: z.string().trim().max(20_000).optional(),
});

export class AiSettingsDto extends createZodDto(aiSettingsSchema) {}
export class UpdateAiSettingsDto extends createZodDto(updateAiSettingsSchema) {}
