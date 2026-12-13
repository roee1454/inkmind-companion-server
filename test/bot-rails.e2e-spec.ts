import { BotTurnService } from '../src/flows/bot/turn/turn.service.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { ConversationsService } from '../src/domain/conversations/conversations.service.js';
import type { Prisma } from '../src/generated/prisma/client.js';
import {
  makeConversation,
  makeCustomer,
  makeMessage,
} from './helpers/factories.js';
import { inDays, openAllWeek, ymd } from './helpers/dates.js';
import { botTools } from './helpers/bot-tools.js';
import {
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

const SECOND = 1000;

/** What the rails and the collect_tattoo_info backstop read: every line of the customer's burst and session. */
describe('Bot rails (e2e, scripted model)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let bot: BotTurnService;

  beforeAll(async () => {
    t = await createTestApp();
    bot = t.app.get(BotTurnService);
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    await t.prisma.staff.update({
      where: { id: owner.staff.id },
      data: { workHours: openAllWeek() },
    });
    await t.app.get(SettingsService).update({ aiEnabled: true });
  });
  afterAll(() => t.close());

  const conversationIn = async (
    data: Partial<Prisma.ConversationUncheckedCreateInput> = {},
  ) => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id, {
      status: 'bot_active',
      ...data,
    });
    return { customer, conversation };
  };
  const reload = (id: string) =>
    t.prisma.conversation.findUniqueOrThrow({ where: { id } });
  const ago = (seconds: number) => new Date(Date.now() - seconds * SECOND);

  describe('the rail reads every line of the burst', () => {
    it('a photo whose caption describes an infection gets the doctor message', async () => {
      const { customer, conversation } = await conversationIn({
        state: 'AWAITING_APPOINTMENT',
      });
      await makeMessage(t, conversation.id, {
        type: 'image',
        body: 'נפוח ויוצאת מוגלה, זה תקין?',
      });
      t.models.script({ text: 'לא אמור להישלח' });

      await bot.run(conversation.id, customer.id);

      expect(t.models.calls).toHaveLength(0);
      expect(t.whatsapp.sentText[0]?.body).toContain('לרופא');
      expect(await reload(conversation.id)).toMatchObject({
        status: 'escalated',
        staffCallReason: 'consultation_alert',
      });
    });

    it('a voice note asking for a full sleeve gets the consultation message', async () => {
      const { customer, conversation } = await conversationIn({
        state: 'WANTS_TO_BOOK',
      });
      await makeMessage(t, conversation.id, {
        type: 'audio',
        body: 'היי אני רוצה שרוול מלא על יד ימין, כמה זה עולה?',
      });
      t.models.script({ text: 'זה יעלה ₪3,000' });

      await bot.run(conversation.id, customer.id);

      expect(t.models.calls).toHaveLength(0);
      expect(t.whatsapp.sentText[0]?.body).toContain('פגישת ייעוץ');
    });

    it('an infection in the first line of two still gets the doctor message', async () => {
      const { customer, conversation } = await conversationIn({
        state: 'AWAITING_APPOINTMENT',
      });
      await makeMessage(t, conversation.id, {
        body: 'יש לי מוגלה בקעקוע מאתמול',
        timestamp: ago(5),
      });
      await makeMessage(t, conversation.id, {
        body: 'מה לעשות?',
        timestamp: ago(2),
      });
      t.models.script({ text: 'לא אמור להישלח' });

      await bot.run(conversation.id, customer.id);

      expect(t.models.calls).toHaveLength(0);
      expect(t.whatsapp.sentText[0]?.body).toContain('לרופא');
    });

    it('reads a line WhatsApp stamped before the bot reply that answered only the line before it', async () => {
      const { customer, conversation } = await conversationIn({
        state: 'COLLECTING_INFO',
      });
      const first = await makeMessage(t, conversation.id, {
        body: 'היי',
        timestamp: ago(10),
      });
      await makeMessage(t, conversation.id, {
        body: 'רוצה כיסוי לקעקוע ישן על היד',
        timestamp: ago(8),
      });
      await makeMessage(t, conversation.id, {
        direction: 'outbound',
        senderType: 'ai_bot',
        body: 'היי! איזה קעקוע חשבת לעשות?',
        timestamp: ago(7),
      });
      await t.prisma.conversation.update({
        where: { id: conversation.id },
        data: { lastProcessedMessageId: first.id },
      });
      t.models.script({ text: 'זה יעלה ₪1,000' });

      await bot.run(conversation.id, customer.id);

      expect(t.models.calls).toHaveLength(0);
      expect(t.whatsapp.sentText[0]?.body).toContain('פגישת ייעוץ');
    });
  });

  describe('collect_tattoo_info reads the whole booking session', () => {
    const smallPiece = {
      type: 'tattoo',
      designDescription: 'פרפר קטן',
      placementSpot: 'זרוע',
      date: ymd(inDays(10)),
      timeSlot: '11:00',
      durationHours: 2,
      customerDeclinedPhotos: true,
    };

    it.each([
      ['image', 'רוצה לכסות את הקעקוע הישן הזה'],
      ['audio', 'בעצם אני רוצה שרוול מלא'],
    ] as const)(
      'refuses a regular session when a %s said it is a big piece',
      async (type, body) => {
        const { customer, conversation } = await conversationIn({
          state: 'COLLECTING_INFO',
        });
        await makeMessage(t, conversation.id, { type, body });

        const result = await botTools(t).run(
          conversation.id,
          customer.id,
          'collect_tattoo_info',
          { ...smallPiece, staffId: owner.staff.id },
        );

        expect(result.status).toBe('needs_consultation');
        expect(
          await t.prisma.appointment.count({
            where: { customerId: customer.id },
          }),
        ).toBe(0);
      },
    );
  });

  describe('after staff hand the conversation back', () => {
    const consultationAsked = async (conversationId: string) => {
      const request = await makeMessage(t, conversationId, {
        body: 'רוצה חצי שרוול על יד שמאל',
        timestamp: ago(600),
      });
      await makeMessage(t, conversationId, {
        direction: 'outbound',
        senderType: 'ai_bot',
        body: 'עבודה כזאת דורשת פגישת ייעוץ, הצוות יחזור אליך',
        timestamp: ago(599),
      });
      await makeMessage(t, conversationId, {
        direction: 'outbound',
        senderType: 'staff',
        body: 'היי, קבענו לך ייעוץ ליום ראשון ב-12:00',
        timestamp: ago(300),
      });
      await t.prisma.conversation.update({
        where: { id: conversationId },
        data: { lastProcessedMessageId: request.id },
      });
      await t.app.get(ConversationsService).handBackToBot(conversationId);
    };

    it('a later mention of the sleeve goes to the model instead of the consultation message again', async () => {
      const { customer, conversation } = await conversationIn({
        state: 'COLLECTING_INFO',
      });
      await consultationAsked(conversation.id);
      await makeMessage(t, conversation.id, {
        body: 'מעולה תודה! כמה זמן בערך לוקח ייעוץ לשרוול?',
      });
      t.models.script({ text: 'עד שעה בערך' });

      await bot.run(conversation.id, customer.id);

      expect(t.models.calls).toHaveLength(1);
      expect(t.whatsapp.sentText.map((m) => m.body)).toEqual(['עד שעה בערך']);
      expect((await reload(conversation.id)).status).toBe('bot_active');
    });

    it('collect_tattoo_info holds a regular session for a small piece although the session mentions the sleeve', async () => {
      const { customer, conversation } = await conversationIn({
        state: 'COLLECTING_INFO',
      });
      await consultationAsked(conversation.id);
      await makeMessage(t, conversation.id, {
        body: 'ובינתיים אפשר לקבוע פרפר קטן על הזרוע?',
      });

      const result = await botTools(t).run(
        conversation.id,
        customer.id,
        'collect_tattoo_info',
        {
          type: 'tattoo',
          designDescription: 'פרפר קטן',
          placementSpot: 'זרוע',
          staffId: owner.staff.id,
          date: ymd(inDays(10)),
          timeSlot: '11:00',
          durationHours: 2,
          customerDeclinedPhotos: true,
        },
      );

      expect(result.status).toBe('success');
      expect(
        await t.prisma.appointment.count({
          where: { customerId: customer.id, status: 'pending' },
        }),
      ).toBe(1);
    });
  });
});
