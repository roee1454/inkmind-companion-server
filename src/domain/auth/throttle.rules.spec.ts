import { throttleTracker } from './throttle.rules.js';

const valid = (token: string) => {
  if (token !== 'good') throw new Error('invalid signature');
  return { sub: 'staff-1' };
};

describe('throttleTracker', () => {
  it('counts a signed-in staff member by their id, whatever address they come from', () => {
    const at = (ip: string) =>
      throttleTracker({ headers: { authorization: 'Bearer good' }, ip }, valid);
    expect(at('10.0.0.2')).toBe('staff:staff-1');
    expect(at('10.0.0.3')).toBe('staff:staff-1');
  });

  it('counts a request without a token, or with a bad one, by address', () => {
    expect(throttleTracker({ headers: {}, ip: '1.2.3.4' }, valid)).toBe(
      'ip:1.2.3.4',
    );
    expect(
      throttleTracker(
        { headers: { authorization: 'Bearer forged' }, ip: '1.2.3.4' },
        valid,
      ),
    ).toBe('ip:1.2.3.4');
    expect(
      throttleTracker(
        { headers: { authorization: 'Basic abc' }, ip: '1.2.3.4' },
        valid,
      ),
    ).toBe('ip:1.2.3.4');
  });
});
