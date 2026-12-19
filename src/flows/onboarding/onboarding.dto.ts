import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CHECKLIST_ITEM_IDS } from './onboarding.rules.js';

/** `step`: 1 the member's name, 2 phone, 3 portfolio, 4 working hours (the wizard's details step asks 1 and 2 together). */
export const onboardingGapSchema = z.object({
  step: z.number().int().min(1).max(4),
  message: z.string(),
});
export const checklistSchema = z.object({
  items: z.partialRecord(
    z.enum(CHECKLIST_ITEM_IDS),
    z.object({ dismissed: z.boolean() }),
  ),
  cardDismissed: z.boolean(),
});
export const checklistItemParamSchema = z.object({
  itemId: z.enum(CHECKLIST_ITEM_IDS),
});

export class OnboardingGapDto extends createZodDto(onboardingGapSchema) {}
export class ChecklistDto extends createZodDto(checklistSchema) {}
export class ChecklistItemParamDto extends createZodDto(
  checklistItemParamSchema,
) {}
