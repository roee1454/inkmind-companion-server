import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { MAX_POLICY_DAYS, MAX_POLICY_MONTHS } from './project-policy.rules.js';

const days = z.number().int().min(1).max(MAX_POLICY_DAYS).nullable();

const fields = {
  touchUpPolicy: z.enum(['free_within_days', 'charged']).nullable(),
  touchUpFreeDays: days,
  depositApplication: z.enum(['first_session', 'last_session']).nullable(),
  depositPerSession: z.enum(['required', 'not_required']).nullable(),
  healingPeriodDays: days,
  consultationFollowupDays: days,
  consultationLostAfterDays: days,
  inquiryLostAfterDays: days,
  dormantAfterMonths: z.number().int().min(1).max(MAX_POLICY_MONTHS).nullable(),
  postProjectFeedback: z.enum(['review_links', 'nps_then_review']).nullable(),
  easyReviewLink: z.url().max(2000).nullable(),
};

/** Every setting, null meaning "not decided yet". */
export const projectPolicySettingsSchema = z.object(fields);

/** Fields left out stay as they are; null clears a decision. */
export const updateProjectPolicySettingsSchema = z.object(
  Object.fromEntries(
    Object.entries(fields).map(([key, schema]) => [key, schema.optional()]),
  ) as { [K in keyof typeof fields]: z.ZodOptional<(typeof fields)[K]> },
);

export class ProjectPolicySettingsDto extends createZodDto(
  projectPolicySettingsSchema,
) {}
export class UpdateProjectPolicySettingsDto extends createZodDto(
  updateProjectPolicySettingsSchema,
) {}
