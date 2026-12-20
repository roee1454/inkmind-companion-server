import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { SETUP_STEP_IDS } from './onboarding.rules.js';

/** `step`: 1 the member's name, 2 phone, 3 portfolio, 4 working hours (the wizard's details step asks 1 and 2 together). */
export const onboardingGapSchema = z.object({
  step: z.number().int().min(1).max(4),
  message: z.string(),
});

const stageSchema = z.number().int().min(1).max(3);

export const setupStepSchema = z.object({
  id: z.enum(SETUP_STEP_IDS),
  /** 1 before the bot can book, 2 so it answers better, 3 for the team. */
  stage: stageSchema,
  done: z.boolean(),
  /** Skipped by the studio (stages 2 and 3 only); never true for a done step. */
  dismissed: z.boolean(),
});
export const setupSchema = z.object({
  /** Every step, in the order the app shows them. */
  steps: z.array(setupStepSchema),
  /** The first stage with a step neither done nor skipped; null when nothing is left. */
  stage: stageSchema.nullable(),
  /** Every stage 1 step is done: the bot can book. */
  botReady: z.boolean(),
  /** The studio hid the setup card for good (allowed once the bot is ready). */
  cardDismissed: z.boolean(),
});
export const setupStepParamSchema = z.object({
  stepId: z.enum(SETUP_STEP_IDS),
});

export class OnboardingGapDto extends createZodDto(onboardingGapSchema) {}
export class SetupDto extends createZodDto(setupSchema) {}
export class SetupStepParamDto extends createZodDto(setupStepParamSchema) {}
