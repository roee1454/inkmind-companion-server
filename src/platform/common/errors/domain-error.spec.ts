import { describe, expect, it } from 'vitest';
import { domainError } from './domain-error.js';
import { ERRORS } from './error-catalogue.js';

describe('domainError', () => {
  it('takes the status and the message from the catalogue', () => {
    const error = domainError('whatsapp_window_closed');
    expect(error.getStatus()).toBe(ERRORS.whatsapp_window_closed.status);
    expect(error.getResponse()).toEqual({
      code: 'whatsapp_window_closed',
      message: ERRORS.whatsapp_window_closed.message,
    });
  });

  it('sends the site message instead of the default when one is given', () => {
    const error = domainError('forbidden', 'אפשר לחסום זמן רק ביומן שלך.');
    expect(error.getStatus()).toBe(403);
    expect(error.getResponse()).toEqual({
      code: 'forbidden',
      message: 'אפשר לחסום זמן רק ביומן שלך.',
    });
  });
});
