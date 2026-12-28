import {
  dismissCard,
  dismissItem,
  emptyChecklist,
  findOnboardingGaps,
  parseChecklist,
  SETUP_STEP_IDS,
  setupView,
  type SetupFacts,
} from './onboarding.rules.js';

describe('findOnboardingGaps', () => {
  const done = {
    name: 'דנה כהן',
    phone: '0501234567',
    portfolioUrl: 'https://instagram.com/x',
    workWindowCount: 3,
  };

  it('is empty when everything is filled', () => {
    expect(findOnboardingGaps(done)).toEqual([]);
  });

  it('reports each gap with its wizard step, in order', () => {
    const gaps = findOnboardingGaps({
      name: '  ',
      phone: null,
      portfolioUrl: '',
      workWindowCount: 0,
    });
    expect(gaps.map((g) => g.step)).toEqual([1, 2, 3, 4]);
  });

  it('treats whitespace-only values as missing', () => {
    expect(
      findOnboardingGaps({ ...done, phone: '   ' }).map((g) => g.step),
    ).toEqual([2]);
  });
});

describe('checklist', () => {
  it('dismissing an item or the card does not touch the other', () => {
    const withItem = dismissItem(emptyChecklist(), 'faq');
    expect(withItem).toEqual({
      items: { faq: { dismissed: true } },
      cardDismissed: false,
    });
    expect(dismissCard(withItem)).toEqual({
      items: { faq: { dismissed: true } },
      cardDismissed: true,
    });
  });

  it('parses stored data and drops anything unknown, malformed or not skippable', () => {
    expect(
      parseChecklist({
        items: {
          faq: { dismissed: true },
          bogus: { dismissed: true },
          team: { dismissed: 'yes' },
          whatsapp: { dismissed: true },
        },
        cardDismissed: true,
      }),
    ).toEqual({
      items: { faq: { dismissed: true } },
      cardDismissed: true,
    });
    for (const raw of [null, undefined, 'x', 5, []])
      expect(parseChecklist(raw)).toEqual(emptyChecklist());
  });

  it('reads the ids an older app stored under their new names', () => {
    expect(
      parseChecklist({
        items: {
          deposit_method: { dismissed: true },
          links_bio: { dismissed: true },
        },
      }),
    ).toEqual({
      items: { portfolio: { dismissed: true } },
      cardDismissed: false,
    });
  });
});

describe('setupView', () => {
  const all = (done: boolean) =>
    Object.fromEntries(SETUP_STEP_IDS.map((id) => [id, done])) as SetupFacts;

  it('lists every step in order with its stage', () => {
    const view = setupView(all(false), emptyChecklist());
    expect(view.steps.map((s) => `${s.stage}:${s.id}`)).toEqual([
      '1:whatsapp',
      '1:work_hours',
      '1:google_calendar',
      '1:payment',
      '2:faq',
      '2:health_form',
      '2:policies',
      '2:closures',
      '2:portfolio',
      '3:past_chats',
      '3:team',
      '3:notifications',
      '3:review_link',
    ]);
    expect(view.stage).toBe(1);
    expect(view.botReady).toBe(false);
  });

  it('moves to stage 2 once stage 1 is done, and skipped steps count as out of the way', () => {
    const facts = {
      ...all(false),
      whatsapp: true,
      work_hours: true,
      google_calendar: true,
      payment: true,
    };
    expect(setupView(facts, emptyChecklist())).toMatchObject({
      stage: 2,
      botReady: true,
    });
    let skipped = emptyChecklist();
    for (const id of [
      'faq',
      'health_form',
      'policies',
      'closures',
      'portfolio',
    ] as const)
      skipped = dismissItem(skipped, id);
    const view = setupView(facts, skipped);
    expect(view.stage).toBe(3);
    expect(view.steps.find((s) => s.id === 'faq')).toMatchObject({
      done: false,
      dismissed: true,
    });
  });

  it('a done step is never shown as skipped, and nothing left means no stage', () => {
    const view = setupView(all(true), dismissItem(emptyChecklist(), 'faq'));
    expect(view.stage).toBeNull();
    expect(view.steps.every((s) => s.done && !s.dismissed)).toBe(true);
  });
});
