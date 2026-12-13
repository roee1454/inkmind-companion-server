import { describe, expect, it } from 'vitest';
import type { MessageType } from '../../../generated/prisma/enums.js';
import { claimsDepositVerdict, evaluateRail } from './rails.rules.js';

const inbound = (body: string, type: MessageType = 'text') => ({
  direction: 'inbound' as const,
  type,
  body,
});
const outbound = (body: string) => ({
  direction: 'outbound' as const,
  type: 'text' as MessageType,
  body,
});

describe('evaluateRail', () => {
  it('stops a cover-up during intake and hands it to staff', () => {
    const rail = evaluateRail({
      state: 'COLLECTING_INFO',
      messages: [inbound('רוצה קאבר על קעקוע ישן')],
    });
    expect(rail?.kind).toBe('big_piece');
    expect(rail?.reason).toBe('consultation_alert');
  });

  it('reads only what the customer wrote since the bot last spoke', () => {
    expect(
      evaluateRail({
        state: 'COLLECTING_INFO',
        messages: [
          inbound('רוצה שרוול'),
          outbound('נעביר לצוות'),
          inbound('סבבה תודה'),
        ],
      }),
    ).toBeNull();
  });

  it('leaves a big piece alone once a session is under way', () => {
    expect(
      evaluateRail({
        state: 'PROJECT_IN_PROGRESS',
        messages: [inbound('הסשן הבא על השרוול')],
      }),
    ).toBeNull();
  });

  it('sends every picture sent while the deposit is awaited to staff', () => {
    expect(
      evaluateRail({
        state: 'AWAIT_PAYMENT',
        messages: [inbound('', 'image')],
      })?.reason,
    ).toBe('receipt_verification');
    expect(
      evaluateRail({ state: 'AWAIT_PAYMENT', messages: [inbound('שילמתי')] }),
    ).toBeNull();
  });

  it('answers signs of an infection with the doctor message, in any state', () => {
    expect(
      evaluateRail({
        state: 'AWAITING_APPOINTMENT',
        messages: [inbound('יש מוגלה בקעקוע')],
      })?.kind,
    ).toBe('medical');
  });
});

describe('claimsDepositVerdict', () => {
  it.each([
    'המקדמה לא תוחזר במקרה כזה',
    'המקדמה חולטה',
    'תקבל החזר מלא',
    'הפסדת את המקדמה',
  ])('catches: %s', (text) => {
    expect(claimsDepositVerdict(text)).toBe(true);
  });

  it('lets a handoff to staff through', () => {
    expect(claimsDepositVerdict('נציג יחזור אליך בנושא המקדמה בהקדם')).toBe(
      false,
    );
  });
});
