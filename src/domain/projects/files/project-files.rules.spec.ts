import { describe, expect, it } from 'vitest';
import { parseFileRef, refList } from './project-files.rules.js';

describe('parseFileRef', () => {
  it('reads every way a customer file is referred to', () => {
    expect(parseFileRef('messages/wamid.A/rose.jpg')).toEqual({ key: 'messages/wamid.A/rose.jpg' });
    expect(parseFileRef('/v1/messages/abc123/media')).toEqual({ messageId: 'abc123' });
    expect(parseFileRef('message:abc123')).toEqual({ messageId: 'abc123' });
    expect(parseFileRef('tz4a98xxat96iws9zmbrgj3a')).toEqual({ messageId: 'tz4a98xxat96iws9zmbrgj3a' });
  });

  it('ignores what is no file of ours', () => {
    expect(parseFileRef('https://example.com/a.jpg')).toBeNull();
    expect(parseFileRef('')).toBeNull();
  });
});

describe('refList', () => {
  it('keeps the strings of a list', () => {
    expect(refList(['a', 1, null, 'b'])).toEqual(['a', 'b']);
    expect(refList(null)).toEqual([]);
    expect(refList({ a: 1 })).toEqual([]);
  });
});
