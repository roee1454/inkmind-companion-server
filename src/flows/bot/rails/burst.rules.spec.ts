import { describe, expect, it } from 'vitest';
import type {
  MessageType,
  SenderType,
} from '../../../generated/prisma/enums.js';
import {
  burstText,
  customerBurst,
  normalizeCustomerText,
} from './burst.rules.js';
import { stampStaffInstruction } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';

describe('normalizeCustomerText', () => {
  it('drops zero-width and bidi marks inside a word', () => {
    expect(normalizeCustomerText('נפ\u200bוח ויש מוג\u200dלה')).toBe(
      'נפוח ויש מוגלה',
    );
    expect(normalizeCustomerText('\u202bשרוול\u202c\u200f')).toBe('שרוול');
  });

  it('drops Hebrew points', () => {
    expect(normalizeCustomerText('ש\u05b7\u05c1ר\u05b0וו\u05bcל')).toBe(
      'שרוול',
    );
  });

  it('writes every quote mark one way', () => {
    expect(normalizeCustomerText('25 ס״מ, 25 ס”מ, 25 ס׳׳מ, 25 ס’מ')).toBe(
      `25 ס"מ, 25 ס"מ, 25 ס"מ, 25 ס'מ`,
    );
  });

  it('turns odd spaces into plain ones', () => {
    expect(normalizeCustomerText('חצי\u00a0שרוול')).toBe('חצי שרוול');
  });
});

const msg = (
  id: string,
  body: string,
  extra: Partial<{
    direction: 'inbound' | 'outbound';
    type: MessageType;
    senderType: SenderType;
  }> = {},
) => ({
  id,
  body,
  direction: extra.direction ?? ('inbound' as const),
  type: extra.type ?? ('text' as MessageType),
  senderType:
    extra.senderType ??
    ((extra.direction ?? 'inbound') === 'inbound' ? 'customer' : 'ai_bot'),
});
const ids = (messages: Array<{ id: string }>) => messages.map((m) => m.id);

describe('customerBurst', () => {
  it('is every inbound message after the one the last turn answered', () => {
    const messages = [
      msg('a', 'היי'),
      msg('b', 'יש לי מוגלה בקעקוע'),
      msg('c', 'מה לעשות?'),
    ];
    expect(ids(customerBurst(messages, null))).toEqual(['a', 'b', 'c']);
    expect(ids(customerBurst(messages, 'a'))).toEqual(['b', 'c']);
  });

  it('keeps a message WhatsApp stamped before the bot reply that did not answer it', () => {
    const messages = [
      msg('m1', 'היי'),
      msg('m2', 'רוצה כיסוי לקעקוע ישן'),
      msg('r', 'היי! איזה קעקוע חשבת לעשות?', { direction: 'outbound' }),
    ];
    expect(ids(customerBurst(messages, 'm1'))).toEqual(['m2']);
  });

  it('starts after what staff wrote, since staff answered what came before', () => {
    const messages = [
      msg('a', 'שלום'),
      msg('b', 'יש לי מוגלה'),
      msg('s', 'ראינו, כדאי לגשת לרופא', {
        direction: 'outbound',
        senderType: 'staff',
      }),
      msg('c', 'תודה'),
    ];
    expect(ids(customerBurst(messages, 'a'))).toEqual(['c']);
  });

  it('reads past an instruction staff left for the bot: it answers nothing the customer wrote', () => {
    const instruction = {
      ...msg('i', stampStaffInstruction('תמשיך איתה לתיאום'), {
        direction: 'outbound',
        senderType: 'staff',
      }),
      whatsappMessageId: 'internal_staff_1',
    };
    const messages = [
      msg('r', 'היי', { direction: 'outbound' }),
      msg('a', 'הקעקוע נפוח ויוצאת ממנו מוגלה'),
      msg('b', 'ואני רוצה גם שרוול מלא'),
      instruction,
    ];
    expect(ids(customerBurst(messages, null))).toEqual(['a', 'b']);
    expect(ids(customerBurst(messages, 'older'))).toEqual(['a', 'b']);
  });

  it('falls back to what came after the last outbound message when the answered one is not in the window', () => {
    const messages = [
      msg('a', 'שלום'),
      msg('r', 'היי', { direction: 'outbound' }),
      msg('b', 'רוצה קעקוע'),
    ];
    expect(ids(customerBurst(messages, 'older'))).toEqual(['b']);
    expect(ids(customerBurst(messages, null))).toEqual(['b']);
  });
});

describe('burstText', () => {
  it('reads text, captions and voice-note transcripts, not locations or contacts', () => {
    expect(
      burstText([
        msg('a', 'היי'),
        msg('b', 'נפוח ויוצאת מוגלה', { type: 'image' }),
        msg('c', 'רוצה שרוול מלא', { type: 'audio' }),
        msg('d', 'כמו בקובץ', { type: 'document' }),
        msg('e', 'רחוב הרצל 1', { type: 'location' }),
        msg('f', 'כרטיס איש קשר: דנה', { type: 'contacts' }),
        msg('g', '', { type: 'image' }),
      ]),
    ).toBe('היי\nנפוח ויוצאת מוגלה\nרוצה שרוול מלא\nכמו בקובץ');
  });

  it('normalizes what it reads', () => {
    expect(burstText([msg('a', 'מוג\u200dלה')])).toBe('מוגלה');
  });
});
