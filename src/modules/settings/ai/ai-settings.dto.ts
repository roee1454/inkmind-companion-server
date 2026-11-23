import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const aiSettingsSchema = z.object({
  aiEnabled: z.boolean(),
  temperature: z.number(),
  systemInstructions: z.string().nullable(),
});

export const updateAiSettingsSchema = z.object({
  aiEnabled: z.boolean().optional(),
  temperature: z.number().min(0).max(2).optional(),
  systemInstructions: z.string().trim().max(20_000).optional(),
});

export class AiSettingsDto extends createZodDto(aiSettingsSchema) {}
export class UpdateAiSettingsDto extends createZodDto(updateAiSettingsSchema) {}
