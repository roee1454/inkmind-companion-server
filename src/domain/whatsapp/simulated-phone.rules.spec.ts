import { isSimulatedId, isSimulatedPhone } from './simulated-phone.rules.js';

describe('simulated numbers', () => {
  it('accepts the +999 range only', () => {
    expect(isSimulatedPhone('+9990000001')).toBe(true);
    expect(isSimulatedPhone('9990000001')).toBe(true);
    expect(isSimulatedPhone('+972501234567')).toBe(false);
    expect(isSimulatedPhone('+99900')).toBe(false);
    expect(isSimulatedPhone('+9990000001; +972501234567')).toBe(false);
  });

  it('recognises simulated ids', () => {
    expect(isSimulatedId('sim.in.abc')).toBe(true);
    expect(isSimulatedId('wamid.HBgM')).toBe(false);
  });
});
