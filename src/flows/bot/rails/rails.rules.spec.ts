import { describe, expect, it } from 'vitest';
import type { MessageType } from '../../../generated/prisma/enums.js';
import { evaluateRail } from './rails.rules.js';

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

  it('reads photo captions and voice-note transcripts', () => {
    expect(
      evaluateRail({
        state: 'AWAITING_APPOINTMENT',
        messages: [inbound('נפוח ויוצאת מוגלה, זה תקין?', 'image')],
      })?.kind,
    ).toBe('medical');
    expect(
      evaluateRail({
        state: 'AWAITING_APPOINTMENT',
        messages: [inbound('הקעקוע נפוח ויש מוגלה', 'audio')],
      })?.kind,
    ).toBe('medical');
    expect(
      evaluateRail({
        state: 'WANTS_TO_BOOK',
        messages: [inbound('היי אני רוצה שרוול מלא על יד ימין', 'audio')],
      })?.kind,
    ).toBe('big_piece');
    expect(
      evaluateRail({
        state: 'COLLECTING_INFO',
        messages: [inbound('רוצה לכסות את הקעקוע הזה, כמה עולה?', 'image')],
      })?.kind,
    ).toBe('big_piece');
  });

  it('checks every line of the burst for signs of an infection, not only the last', () => {
    const rail = evaluateRail({
      state: 'AWAITING_APPOINTMENT',
      messages: [
        outbound('נתראה ביום שלישי!'),
        inbound('יש לי מוגלה בקעקוע מאתמול'),
        inbound('מה לעשות?'),
      ],
    });
    expect(rail?.kind).toBe('medical');
    expect(rail?.details).toContain('יש לי מוגלה בקעקוע מאתמול');
  });

  it('reads a line stamped before the bot reply that did not answer it', () => {
    expect(
      evaluateRail({
        state: 'COLLECTING_INFO',
        lastProcessedMessageId: 'm1',
        messages: [
          { id: 'm1', ...inbound('היי') },
          { id: 'm2', ...inbound('רוצה כיסוי לקעקוע ישן על היד') },
          { id: 'r', ...outbound('היי! איזה קעקוע חשבת לעשות?') },
        ],
      })?.kind,
    ).toBe('big_piece');
  });

  it('leaves big pieces to staff and the model once staff handed the conversation back this session', () => {
    const messages = [
      inbound('רוצה חצי שרוול'),
      outbound('עבודה כזאת דורשת פגישת ייעוץ...'),
      outbound('היי, קבענו לך ייעוץ ליום ראשון ב-12:00'),
      inbound('מעולה תודה! כמה זמן בערך לוקח ייעוץ לשרוול?'),
    ];
    expect(
      evaluateRail({
        state: 'COLLECTING_INFO',
        messages,
        bigPieceCleared: true,
      }),
    ).toBeNull();
    expect(
      evaluateRail({
        state: 'COLLECTING_INFO',
        messages: [inbound('הקעקוע מודלק')],
        bigPieceCleared: true,
      })?.kind,
    ).toBe('medical');
  });
});
