/** Pure rules for onboarding and the dashboard setup checklist. No Nest or Prisma imports. */

export const CHECKLIST_ITEM_IDS = [
  'whatsapp',
  'google_calendar',
  'deposit_method',
  'team',
  'closures',
  'links_bio',
  'faq',
] as const;
export type ChecklistItemId = (typeof CHECKLIST_ITEM_IDS)[number];

export interface Checklist {
  items: Partial<Record<ChecklistItemId, { dismissed: boolean }>>;
  /** "Don't show again" on the dashboard card: hides the whole card, not one item. */
  cardDismissed: boolean;
}

export const emptyChecklist = (): Checklist => ({
  items: {},
  cardDismissed: false,
});

/** Reads the stored JSON, ignoring anything that is not a known item (old or damaged data). */
export function parseChecklist(raw: unknown): Checklist {
  if (!raw || typeof raw !== 'object') return emptyChecklist();
  const stored = raw as {
    items?: Record<string, { dismissed?: unknown }>;
    cardDismissed?: unknown;
  };
  const items: Checklist['items'] = {};
  for (const id of CHECKLIST_ITEM_IDS) {
    if (stored.items?.[id]?.dismissed === true) items[id] = { dismissed: true };
  }
  return { items, cardDismissed: stored.cardDismissed === true };
}

export const dismissItem = (
  checklist: Checklist,
  id: ChecklistItemId,
): Checklist => ({
  ...checklist,
  items: { ...checklist.items, [id]: { dismissed: true } },
});
export const dismissCard = (checklist: Checklist): Checklist => ({
  ...checklist,
  cardDismissed: true,
});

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
