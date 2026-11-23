import { StaffRole } from '../../generated/prisma/enums.js';
import { staffRoleSchema } from '../auth/auth.dto.js';
import { normalizeUrl, parseWorkHours } from './staff.rules.js';

describe('normalizeUrl', () => {
  it.each([
    ['instagram.com/noa', 'https://instagram.com/noa'],
    ['  https://noa.art  ', 'https://noa.art'],
    ['HTTP://noa.art', 'HTTP://noa.art'],
    ['', null],
    ['   ', null],
    [null, null],
    [undefined, null],
  ])('%j becomes %j', (input, expected) => {
    expect(normalizeUrl(input)).toBe(expected);
  });
});

describe('parseWorkHours', () => {
  it('keeps valid windows', () => {
    const windows = [{ dayOfWeek: 1, startTime: '10:00', endTime: '18:00' }];
    expect(parseWorkHours(windows)).toEqual(windows);
  });

  it.each([
    [null],
    ['x'],
    [[{ dayOfWeek: 9, startTime: '10:00', endTime: '18:00' }]],
    [[{ day: 1 }]],
  ])('reads %j as no hours', (value) => {
    expect(parseWorkHours(value)).toEqual([]);
  });
});

describe('staff role', () => {
  it('matches the Prisma enum, so the API and the database cannot drift', () => {
    expect([...staffRoleSchema.options].sort()).toEqual(
      Object.values(StaffRole).sort(),
    );
  });
});
