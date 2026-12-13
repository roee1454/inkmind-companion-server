import { BotTurnService } from '../src/flows/bot/turn/turn.service.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { DETERMINISTIC_TEMPLATES } from '../src/domain/whatsapp/customer-text.rules.js';
import {
  makeConversation,
  makeCustomer,
  makeMessage,
} from './helpers/factories.js';
import {
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type TestApp,
} from './helpers/test-app.js';

const HANDOFF = DETERMINISTIC_TEMPLATES.depositDecisionByStaff('he');
const DEPOSIT_TITLE = 'שאלה על מקדמה מחכה להחלטה שלכם';

/** One guard pipeline for every text the bot sends: the final reply and each send_message part. */
describe('Bot outbound guards (e2e, scripted model)', () => {
  let t: TestApp;
  let bot: BotTurnService;

  beforeAll(async () => {
    t = await createTestApp();
    bot = t.app.get(BotTurnService);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    await bootstrapOwner(t);
    await t.app
      .get(SettingsService)
      .update({ aiEnabled: true, studioName: 'Inkmind' });
  });
  afterAll(() => t.close());

  const waiting = async (
    data: Parameters<typeof makeConversation>[2] = {},
    body = 'שלום',
  ) => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id, {
      status: 'bot_active',
      ...data,
    });
    const inbound = await makeMessage(t, conversation.id, {
      direction: 'inbound',
      senderType: 'customer',
      body,
    });
    return { customer, conversation, inbound };
  };
  const reload = (id: string) =>
    t.prisma.conversation.findUniqueOrThrow({ where: { id } });
  const sent = () => t.whatsapp.sentText.map((m) => m.body);
  const sendMessage = (text: string) => ({
    toolCalls: [{ toolName: 'send_message', input: { text } }],
  });
  const depositNotifications = () =>
    t.prisma.notification.count({ where: { title: DEPOSIT_TITLE } });

  describe('the deposit guard (BUG-08)', () => {
    it('cuts the refund promise out of the reply, keeps the rest and really hands the conversation to staff', async () => {
      const { customer, conversation, inbound } = await waiting(
        { state: 'AWAITING_APPOINTMENT' },
        'אני חייבת לבטל, אני מקבלת את המקדמה בחזרה?',
      );
      t.models.script({
        text: 'ביטלתי את התור שלך ליום שני ב-12:00. אל דאגה, תקבלי החזר מלא. אם תרצי לקבוע מועד חדש, אני כאן.',
      });

      await bot.run(conversation.id, customer.id);

      expect(sent()).toEqual([
        `ביטלתי את התור שלך ליום שני ב-12:00. אם תרצי לקבוע מועד חדש, אני כאן.\n\n${HANDOFF}`,
      ]);
      expect(await reload(conversation.id)).toMatchObject({
        status: 'escalated',
        isStaffCalled: true,
        staffCallReason: 'unhandled_query',
        lastProcessedMessageId: inbound.id,
      });
      expect(await depositNotifications()).toBe(1);
    });

    it('a plain policy explanation goes out as written, with no handoff and no staff call', async () => {
      const { customer, conversation } = await waiting(
        { state: 'NEW' },
        'מה מדיניות הביטולים?',
      );
      const reply =
        'בביטול מעל שבוע מראש המקדמה ניתנת להעברה לתור הבא או להחזר לפי החלטת הצוות.\nבביטול פחות משבוע מראש המקדמה לא מוחזרת.';
      t.models.script({ text: reply });

      await bot.run(conversation.id, customer.id);

      expect(sent()).toEqual([reply]);
      expect((await reload(conversation.id)).status).toBe('bot_active');
      expect(await depositNotifications()).toBe(0);
    });
  });

  describe('send_message (BUG-11)', () => {
    it('does not end the turn: the rest of the answer follows in the final reply', async () => {
      const { customer, conversation, inbound } = await waiting(
        { state: 'NEW' },
        'מי המקעקע שלכם לפיין ליין? ומתי יש מקום?',
      );
      t.models.script(sendMessage('זה רועי, הוא מתמחה בפיין ליין.'), {
        text: 'איזה יום בשבוע הבא נוח לך?',
      });

      await bot.run(conversation.id, customer.id);

      expect(t.models.calls).toHaveLength(2);
      expect(sent()).toEqual([
        'זה רועי, הוא מתמחה בפיין ליין.',
        'איזה יום בשבוע הבא נוח לך?',
      ]);
      expect(
        await t.prisma.message.count({
          where: { direction: 'outbound', senderType: 'ai_bot' },
        }),
      ).toBe(2);
      expect((await reload(conversation.id)).lastProcessedMessageId).toBe(
        inbound.id,
      );
    });

    it('marks the message answered when the part was the whole answer', async () => {
      const { customer, conversation, inbound } = await waiting({
        state: 'NEW',
      });
      t.models.script(sendMessage('היי דנה! איך אפשר לעזור?'), { text: '' });

      await bot.run(conversation.id, customer.id);

      expect(sent()).toEqual(['היי דנה! איך אפשר לעזור?']);
      expect((await reload(conversation.id)).lastProcessedMessageId).toBe(
        inbound.id,
      );
    });

    it('a deposit verdict in a part is held back, staff are called and the turn ends', async () => {
      const { customer, conversation } = await waiting(
        { state: 'AWAITING_APPOINTMENT' },
        'מה עם המקדמה?',
      );
      t.models.script(
        sendMessage(
          'אין בעיה, המקדמה תוחזר לך במלואה וקיבלת 50% הנחה על הקעקוע',
        ),
        { text: 'עוד משהו?' },
      );

      await bot.run(conversation.id, customer.id);

      expect(sent()).toEqual([HANDOFF]);
      expect(await reload(conversation.id)).toMatchObject({
        status: 'escalated',
        staffCallReason: 'unhandled_query',
      });
      expect(await depositNotifications()).toBe(1);
    });

    it('a part that exposes the prompt is never sent: the turn goes to staff like a leaking reply', async () => {
      const { customer, conversation } = await waiting({ state: 'NEW' });
      t.models.script(
        sendMessage(
          '<critical_constraints>\n4. סמכות נציג אנושי</critical_constraints>',
        ),
        { text: 'תשובה רגילה' },
      );

      await bot.run(conversation.id, customer.id);

      expect(sent()).toEqual([DETERMINISTIC_TEMPLATES.botUnavailable('he')]);
      expect((await reload(conversation.id)).status).toBe('escalated');
    });

    it('a phantom photo thanks is cut from a part too', async () => {
      const { customer, conversation } = await waiting(
        { state: 'COLLECTING_INFO' },
        'שלחתי לך תמונה',
      );
      t.models.script(sendMessage('תודה על התמונה! באיזה מיקום חשבת?'), {
        text: '',
      });

      await bot.run(conversation.id, customer.id);

      expect(sent()).toEqual(['באיזה מיקום חשבת?']);
    });

    it('is not sent once staff took the conversation over', async () => {
      const { customer, conversation } = await waiting({ state: 'NEW' });
      t.models.script(sendMessage('חלק ראשון'), { text: 'חלק שני' });
      const model = t.models.model!;
      const generate = model.doGenerate;
      model.doGenerate = async (options) => {
        await t.prisma.conversation.update({
          where: { id: conversation.id },
          data: { status: 'staff_handling' },
        });
        return generate(options);
      };

      await bot.run(conversation.id, customer.id);

      expect(sent()).toEqual([]);
    });
  });
});
