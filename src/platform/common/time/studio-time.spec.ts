import { formatStudioDate, formatStudioTime } from './studio-time.js';

describe('studio time', () => {
  const instant = new Date('2026-07-01T20:30:00Z');

  it('shows the wall clock of the studio, not of the server', () => {
    expect(formatStudioTime(instant, 'Asia/Jerusalem')).toBe('23:30');
    expect(formatStudioTime(instant, 'UTC')).toBe('20:30');
  });

  it('rolls the date over with the timezone', () => {
    expect(formatStudioDate(instant, 'Asia/Jerusalem')).toBe('01/07/2026');
    expect(
      formatStudioDate(new Date('2026-07-01T22:30:00Z'), 'Asia/Jerusalem'),
    ).toBe('02/07/2026');
  });

  it('shows midnight as 00:00', () => {
    expect(
      formatStudioTime(new Date('2026-01-01T22:00:00Z'), 'Asia/Jerusalem'),
    ).toBe('00:00');
  });
});
