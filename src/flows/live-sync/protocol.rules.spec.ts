import { latestPerEntity, parseClientFrame } from './protocol.rules.js';

describe('live stream protocol', () => {
  it('reads the frames a client may send and nothing else', () => {
    expect(
      parseClientFrame('{"type":"hello","token":"t","cursor":"1:2"}'),
    ).toEqual({
      type: 'hello',
      token: 't',
      cursor: '1:2',
    });
    expect(parseClientFrame('{"type":"pong"}')).toEqual({ type: 'pong' });
    expect(parseClientFrame('{"type":"hello"}')).toBeNull();
    expect(parseClientFrame('{"type":"subscribe"}')).toBeNull();
    expect(parseClientFrame('not json')).toBeNull();
  });

  it('keeps the last write of each entity, in the order of those last writes', () => {
    const rows = [
      { entity: 'message', entityId: 'm1', op: 'upsert' as const },
      { entity: 'conversation', entityId: 'c1', op: 'upsert' as const },
      { entity: 'message', entityId: 'm1', op: 'upsert' as const },
      { entity: 'message', entityId: 'm2', op: 'delete' as const },
    ];
    expect(
      latestPerEntity(rows).map((r) => `${r.entity}:${r.entityId}`),
    ).toEqual(['conversation:c1', 'message:m1', 'message:m2']);
  });
});
