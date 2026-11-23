import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const activeAgentPoliciesSchema = z.object({
  studioName: z.string(),
  healthDeclaration: z.object({
    formUrl: z.string().nullable(),
    validityMonths: z.number().int(),
    validityText: z.string(),
    isConfigured: z.boolean(),
  }),
  cancellation: z.object({
    cutoffHours: z.number().int(),
    summaryText: z.string(),
  }),
  deposit: z.object({
    required: z.boolean(),
    defaultAmount: z.number().int().nullable(),
    hasInstructions: z.boolean(),
    paymentInstructions: z.string().nullable(),
  }),
  reviewLink: z.string().nullable(),
  ironRules: z.object({
    /** Non-empty lines of the owner's custom instructions. */
    count: z.number().int(),
    customInstructions: z.string().nullable(),
  }),
});

export const testAiConnectionSchema = z.object({
  temperature: z.number().min(0).max(2),
  maxTokens: z.number().int().min(1).max(200_000).nullable().optional(),
});

export const testAiConnectionResultSchema = z.object({
  /** What the model answered to a one-word prompt. */
  sample: z.string(),
});

export class ActiveAgentPoliciesDto extends createZodDto(
  activeAgentPoliciesSchema,
) {}
export class TestAiConnectionDto extends createZodDto(testAiConnectionSchema) {}
export class TestAiConnectionResultDto extends createZodDto(
  testAiConnectionResultSchema,
) {}
