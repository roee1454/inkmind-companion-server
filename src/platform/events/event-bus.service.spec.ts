import { EventBus } from './event-bus.service.js';

describe('EventBus', () => {
  it('runs every listener of an event before publish resolves', async () => {
    const bus = new EventBus();
    const seen: string[] = [];
    bus.on('staff.deactivated', async ({ staffId }) => {
      await Promise.resolve();
      seen.push(`a:${staffId}`);
    });
    bus.on('staff.deactivated', ({ staffId }) => {
      seen.push(`b:${staffId}`);
    });
    await bus.publish('staff.deactivated', { staffId: 's1' });
    expect(seen).toEqual(['a:s1', 'b:s1']);
  });

  it('never throws because a listener failed, and still runs the others', async () => {
    const bus = new EventBus();
    const seen: string[] = [];
    bus.on('staff.deactivated', () => {
      throw new Error('boom');
    });
    bus.on('staff.deactivated', () => {
      seen.push('after');
    });
    await expect(
      bus.publish('staff.deactivated', { staffId: 's1' }),
    ).resolves.toBeUndefined();
    expect(seen).toEqual(['after']);
  });

  it('does nothing for an event nobody listens to', async () => {
    await expect(
      new EventBus().publish('staff.password-set', { staffId: 's1' }),
    ).resolves.toBeUndefined();
  });
});
