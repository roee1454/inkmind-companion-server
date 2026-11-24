import { STATUS_RANK, advancesStatus } from './message-status.rules.js';

describe('status ranking', () => {
  it('lets a failure outrank every later delivery status', () => {
    expect(STATUS_RANK.failed).toBeGreaterThan(STATUS_RANK.read);
    expect(STATUS_RANK.read).toBeGreaterThan(STATUS_RANK.delivered);
    expect(STATUS_RANK.delivered).toBeGreaterThan(STATUS_RANK.sent);
  });
});

describe('advancesStatus', () => {
  it('moves forward, keeps the more advanced status and ignores unknown ones', () => {
    expect(advancesStatus(null, 'sent')).toBe(true);
    expect(advancesStatus('sent', 'delivered')).toBe(true);
    expect(advancesStatus('read', 'delivered')).toBe(false);
    expect(advancesStatus('read', 'failed')).toBe(true);
    expect(advancesStatus('failed', 'read')).toBe(false);
    expect(advancesStatus('sent', 'deleted')).toBe(false);
  });
});
