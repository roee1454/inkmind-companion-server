import { describe, expect, it } from 'vitest';
import {
  WHATSAPP_WINDOW_MS,
  windowExpiresAfter,
  windowOpen,
} from './whatsapp-window.rules.js';

const now = new Date('2026-06-10T12:00:00Z');

describe('windowOpen', () => {
  it('is closed when the customer never wrote', () => {
    expect(windowOpen(null, now)).toBe(false);
    expect(windowOpen({ whatsappWindowExpiresAt: null }, now)).toBe(false);
  });

  it('is open until the stored expiry and closed from then on', () => {
    const open = { whatsappWindowExpiresAt: new Date(now.getTime() + 1) };
    const edge = { whatsappWindowExpiresAt: new Date(now.getTime()) };
    expect(windowOpen(open, now)).toBe(true);
    expect(windowOpen(edge, now)).toBe(false);
  });

  it('expires 24 hours after the customer’s message', () => {
    expect(windowExpiresAfter(now).getTime() - now.getTime()).toBe(
      WHATSAPP_WINDOW_MS,
    );
  });
});
