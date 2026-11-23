import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SecretBox } from './secret-box.js';

const key = () => randomBytes(32).toString('base64');

describe('SecretBox', () => {
  it('round-trips text, and never stores it readable or the same twice', () => {
    const box = new SecretBox(key());
    const a = box.encrypt('ya29.token-שלום');
    expect(a).not.toContain('token');
    expect(a).not.toBe(box.encrypt('ya29.token-שלום'));
    expect(box.decrypt(a)).toBe('ya29.token-שלום');
  });

  it('refuses another key and a tampered value', () => {
    const stored = new SecretBox(key()).encrypt('secret');
    expect(() => new SecretBox(key()).decrypt(stored)).toThrow();
    const box = new SecretBox(key());
    const good = box.encrypt('secret');
    const parts = good.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => box.decrypt(parts.join('.'))).toThrow();
    expect(() => box.decrypt('plain text')).toThrow('unreadable');
  });

  it('needs a 32-byte key', () => {
    expect(() => new SecretBox(Buffer.alloc(16).toString('base64'))).toThrow(
      '32 bytes',
    );
  });
});
