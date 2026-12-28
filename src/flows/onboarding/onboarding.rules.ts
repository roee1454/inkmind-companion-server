/** Pure rules for onboarding and the studio setup steps. No Nest or Prisma imports. */

/**
 * The setup steps, in the order they are shown. `stage` 1 is what the bot needs before it can book anyone, 2 makes
 * it answer better, 3 is for the team. Stage 1 steps cannot be skipped.
 */
export const SETUP_STEPS = [
  { id: 'whatsapp', stage: 1 },
  { id: 'work_hours', stage: 1 },
  { id: 'google_calendar', stage: 1 },
  { id: 'payment', stage: 1 },
  { id: 'faq', stage: 2 },
  { id: 'health_form', stage: 2 },
  { id: 'policies', stage: 2 },
  { id: 'closures', stage: 2 },
  { id: 'portfolio', stage: 2 },
  { id: 'past_chats', stage: 3 },
  { id: 'team', stage: 3 },
  { id: 'notifications', stage: 3 },
  { id: 'review_link', stage: 3 },
] as const;
export type SetupStepId = (typeof SETUP_STEPS)[number]['id'];
export type SetupStage = 1 | 2 | 3;
export const SETUP_STEP_IDS = SETUP_STEPS.map((s) => s.id) as [
  SetupStepId,
  ...SetupStepId[],
];

export const stageOf = (id: SetupStepId): SetupStage =>
  SETUP_STEPS.find((s) => s.id === id)!.stage;

/** Ids an older app stored before the steps were renamed. */
const LEGACY_IDS: Record<string, SetupStepId> = {
  deposit_method: 'payment',
  links_bio: 'portfolio',
};

/** What the server stores: skipped steps, and whether the studio hid the whole thing for good. */
export interface Checklist {
  items: Partial<Record<SetupStepId, { dismissed: boolean }>>;
  cardDismissed: boolean;
}

export const emptyChecklist = (): Checklist => ({
  items: {},
  cardDismissed: false,
});

/** Reads the stored JSON, ignoring anything that is not a step that can be skipped (old or damaged data). */
export function parseChecklist(raw: unknown): Checklist {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return emptyChecklist();
  const stored = raw as {
    items?: Record<string, { dismissed?: unknown }>;
    cardDismissed?: unknown;
  };
  const items: Checklist['items'] = {};
  for (const [key, value] of Object.entries(stored.items ?? {})) {
    const id = LEGACY_IDS[key] ?? key;
    if (!isStepId(id) || stageOf(id) === 1) continue;
    if (value?.dismissed === true) items[id] = { dismissed: true };
  }
  return { items, cardDismissed: stored.cardDismissed === true };
}

const isStepId = (id: string): id is SetupStepId =>
  (SETUP_STEP_IDS as string[]).includes(id);

export const dismissItem = (
  checklist: Checklist,
  id: SetupStepId,
): Checklist => ({
  ...checklist,
  items: { ...checklist.items, [id]: { dismissed: true } },
});
export const dismissCard = (checklist: Checklist): Checklist => ({
  ...checklist,
  cardDismissed: true,
});

/** Whether each step is done. Some are about the studio, some about the member asking (calendar, portfolio, device). */
export type SetupFacts = Record<SetupStepId, boolean>;

export interface SetupStep {
  id: SetupStepId;
  stage: SetupStage;
  done: boolean;
  dismissed: boolean;
}

export interface SetupView {
  steps: SetupStep[];
  /** The first stage with a step that is neither done nor skipped; null when nothing is left. */
  stage: SetupStage | null;
  /** Stage 1 is done: the bot has what it needs to book. */
  botReady: boolean;
  cardDismissed: boolean;
}

export function setupView(facts: SetupFacts, checklist: Checklist): SetupView {
  const steps = SETUP_STEPS.map(({ id, stage }) => ({
    id,
    stage,
    done: facts[id],
    dismissed: !facts[id] && checklist.items[id]?.dismissed === true,
  }));
  const open = steps.find((s) => !s.done && !s.dismissed);
  return {
    steps,
    stage: open?.stage ?? null,
    botReady: steps.every((s) => s.stage !== 1 || s.done),
    cardDismissed: checklist.cardDismissed,
  };
}

export interface OnboardingGap {
  /** The wizard step that fixes it. */
  step: 1 | 2 | 3 | 4;
  message: string;
}

export interface OnboardingFacts {
  /** The member's own name: empty after a first Google sign-in, which does not take it from Google. */
  name: string;
  phone: string | null;
  portfolioUrl: string | null;
  workWindowCount: number;
}

/** What must be filled before onboarding can complete, in wizard order. Empty means it can. */
export function findOnboardingGaps(facts: OnboardingFacts): OnboardingGap[] {
  const gaps: OnboardingGap[] = [];
  if (!facts.name.trim()) gaps.push({ step: 1, message: 'חסר שם מלא.' });
  if (!facts.phone?.trim()) gaps.push({ step: 2, message: 'חסר מספר טלפון.' });
  if (!facts.portfolioUrl?.trim())
    gaps.push({ step: 3, message: 'חסר קישור לתיק עבודות או לאינסטגרם.' });
  if (facts.workWindowCount === 0)
    gaps.push({ step: 4, message: 'לא הוגדר אף יום עבודה.' });
  return gaps;
}

/** Filled text: not null and not only spaces. */
export const filled = (value: string | null | undefined): boolean =>
  !!value?.trim();
