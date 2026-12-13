import { describe, expect, it } from 'vitest';
import { companionToolLine, companionsMessage } from './companions.rules.js';

describe('companionsMessage', () => {
  it('says, person by person, what was held and what was not', () => {
    const text = companionsMessage([
      {
        name: 'מאיה',
        held: true,
        isNew: true,
        type: 'tattoo',
        artistName: 'רועי',
        dateYmd: '2027-03-08',
        timeSlot: '12:00',
      },
      { name: 'נועה', held: false, miss: 'slot_taken' },
    ]);
    const lines = text?.split('\n') ?? [];
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('הבקשה של מאיה');
    expect(lines[0]).toContain('12:00');
    expect(lines[0]).toContain('רועי');
    expect(lines[1]).toContain('הבקשה של נועה לא הצלחתי לרשום');
    expect(lines[1]).toContain('תפוס');
  });

  it('has nothing new to say when the same hold was already there', () => {
    expect(
      companionsMessage([
        {
          name: 'מאיה',
          held: true,
          isNew: false,
          type: 'sketch',
          artistName: 'רועי',
          dateYmd: '2027-03-08',
          timeSlot: '12:00',
        },
      ]),
    ).toBeNull();
    expect(companionsMessage([])).toBeNull();
  });
});

describe('companionToolLine', () => {
  it('tells the model to report a miss only when the customer was not told already', () => {
    const miss = {
      name: 'נועה',
      held: false as const,
      miss: 'slot_taken' as const,
    };
    expect(companionToolLine(miss, true)).toContain('הלקוח קיבל על כך הודעה');
    expect(companionToolLine(miss, false)).toContain('אמור/י ללקוח');
  });
});
