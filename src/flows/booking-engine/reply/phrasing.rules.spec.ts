import { describe, expect, it } from 'vitest';
import { formatWorkHours, mergeWorkHours } from './phrasing.rules.js';

describe('mergeWorkHours', () => {
  it('spans each day from the earliest artist start to the latest end', () => {
    const roee = [{ dayOfWeek: 0, startTime: '10:00', endTime: '18:00' }, { dayOfWeek: 5, startTime: '09:00', endTime: '14:00' }];
    const maya = [{ dayOfWeek: 0, startTime: '09:00', endTime: '16:00' }];
    expect(formatWorkHours(mergeWorkHours([roee, maya]))).toBe('ראשון 09:00-18:00; שישי 09:00-14:00');
  });
});
