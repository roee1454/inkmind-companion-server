import { decodeCursor, encodeCursor } from './cursor.js';

describe('cursor', () => {
  it('round-trips a timestamp and an id', () => {
    const at = new Date('2026-11-23T10:15:30.123Z');
    expect(decodeCursor(encodeCursor(at, 'abc'))).toEqual({
      updatedAt: at,
      id: 'abc',
    });
  });

  it.each([
    '',
    'not-base64-json',
    Buffer.from('{"u":"x","i":"a"}').toString('base64url'),
    Buffer.from('{"u":"2026-01-01T00:00:00Z"}').toString('base64url'),
    Buffer.from('[]').toString('base64url'),
  ])('rejects %j', (cursor) => {
    expect(decodeCursor(cursor)).toBeNull();
  });
});
