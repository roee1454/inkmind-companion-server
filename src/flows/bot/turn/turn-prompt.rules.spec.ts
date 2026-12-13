import { describe, expect, it } from 'vitest';
import type { ModelMessage } from 'ai';
import { buildTurnPrompt } from './turn-prompt.rules.js';
import type { StudioAgentRuntimeConfig } from '../config/config.rules.js';
import type {
  Conversation,
  Customer,
  Message,
} from '../../../generated/prisma/client.js';
import { stampStaffInstruction } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';

const settings = {
  ironRules: { customInstructions: null },
  healthDeclaration: {
    formUrl: 'https://forms.example/health',
    validityMonths: 6,
    validitySummaryHebrew: 'חצי שנה',
  },
  deposit: { paymentInstructions: 'ביט', required: true, defaultAmount: 200 },
  cancellation: { summaryHebrew: 'ביטול עד 48 שעות', cutoffHours: 48 },
  reviewLink: null,
  studio: { name: 'INKMIND' },
} as unknown as StudioAgentRuntimeConfig;

let n = 0;
const message = (
  id: string,
  body: string,
  data: Partial<Message> = {},
): Message =>
  ({
    id,
    body,
    type: 'text',
    direction: 'inbound',
    senderType: 'customer',
    whatsappMessageId: `wamid.${id}`,
    timestamp: new Date(Date.UTC(2026, 11, 13, 8, 0, ++n)),
    ...data,
  }) as Message;
const customer = (id: string, body: string, type = 'text') =>
  message(id, body, { type } as Partial<Message>);
const bot = (id: string, body: string) =>
  message(id, body, { direction: 'outbound', senderType: 'ai_bot' });
const instruction = (id: string, text: string) =>
  message(id, stampStaffInstruction(text), {
    direction: 'outbound',
    senderType: 'staff',
    whatsappMessageId: `internal_staff_${id}`,
  });

const build = (
  state: string,
  messages: Message[],
  lastProcessedMessageId: string | null = null,
) =>
  buildTurnPrompt({
    settings,
    conversation: {
      id: 'c1',
      state,
      staffCallReason: null,
      tattooInfo: null,
      lastProcessedMessageId,
    } as unknown as Conversation,
    customer: {
      id: 'u1',
      name: 'דנה',
      phone: '+972500000000',
      healthDeclarationSigned: false,
      healthDeclarationDate: null,
    } as unknown as Customer,
    messages,
    activeAppointments: [],
    pastInfo: {
      isReturning: false,
      totalPastAppointments: 0,
      lastStaffName: null,
      lastTattooDescription: null,
    },
    projectContext: null,
    artists: [{ id: 'staff_roee', name: 'רועי' }],
    faqs: [],
    now: new Date(Date.UTC(2026, 11, 13, 10, 0)),
  });

const textOf = (m: ModelMessage) =>
  (m.content as Array<{ text: string }>).map((p) => p.text).join('\n');
const promptText = (p: ReturnType<typeof build>) =>
  p.history.map(textOf).join('\n');

describe('a staff instruction lasts until the bot answers it', () => {
  it('is the active directive while the bot has not replied since', () => {
    const p = build('COLLECTING_INFO', [
      customer('c1', 'אפשר לבטל את התור של שלישי?'),
      bot('b1', 'מעבירה את הבקשה לצוות'),
      instruction('i1', 'תבטל לה את התור של יום שלישי'),
    ]);
    expect(p.activeStaffInstruction).toBe('תבטל לה את התור של יום שלישי');
    expect(promptText(p)).toContain('תבטל לה את התור של יום שלישי');
  });

  it('is gone once the bot replied after it, on every later turn', () => {
    const p = build(
      'COLLECTING_INFO',
      [
        customer('c1', 'היי, יש לי תור ביום שלישי, אפשר לבטל?'),
        bot('b1', 'מעבירה את הבקשה לצוות'),
        instruction('i1', 'תבטל לה את התור של יום שלישי'),
        bot('b2', 'בוצע, התור של יום שלישי בוטל. רוצה לקבוע מועד חדש?'),
        customer('c2', 'כן, אפשר לקבוע לחודש הבא?'),
        bot('b3', 'בטח, איזה יום מתאים לך?'),
        customer('c3', 'יום ראשון ה-10. ואני ממש לא מרוצה מהיחס בפעם הקודמת'),
      ],
      'c2',
    );
    expect(p.activeStaffInstruction).toBeNull();
    expect(promptText(p)).not.toContain('תבטל לה את התור');
    expect(p.dynamicPrompt).not.toContain('active_staff_directive');
    expect(p.dynamicPrompt).not.toContain('איסור מוחלט לפנות שוב לצוות');
  });
});
