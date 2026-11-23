import {
  dismissCard,
  dismissItem,
  emptyChecklist,
  findOnboardingGaps,
  parseChecklist,
} from './onboarding.rules.js';

describe('findOnboardingGaps', () => {
  const done = {
    studioName: 'INKMIND',
    phone: '0501234567',
    portfolioUrl: 'https://instagram.com/x',
    workWindowCount: 3,
  };

  it('is empty when everything is filled', () => {
    expect(findOnboardingGaps(done)).toEqual([]);
  });

  it('reports each gap with its wizard step, in order', () => {
    const gaps = findOnboardingGaps({
      studioName: '  ',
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

  it('parses stored data and drops anything unknown or malformed', () => {
    expect(
      parseChecklist({
        items: {
          faq: { dismissed: true },
          bogus: { dismissed: true },
          team: { dismissed: 'yes' },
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
});
