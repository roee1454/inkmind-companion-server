import { BotTurnService } from '../src/flows/bot/turn/turn.service.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import type { ConversationState } from '../src/generated/prisma/enums.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeMessage,
} from './helpers/factories.js';
import {
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

/** cluster6-state-machine-sync.test.ts: the bot tools that move the funnel, and what they clear or create. */
describe('Bot tools that move the funnel (e2e)', () => {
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
    await t.app
      .get(SettingsService)
      .update({ aiEnabled: true, studioName: 'Inkmind' });
  });
  afterAll(() => t.close());

  const turn = async (
    state: ConversationState,
    tool: { toolName: string; input?: Record<string, unknown> },
    tattooInfo?: object,
  ) => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id, {
      status: 'bot_active',
      state,
      ...(tattooInfo ? { tattooInfo } : {}),
    });
    await makeMessage(t, conversation.id, {
      direction: 'inbound',
      senderType: 'customer',
      body: 'שלום',
    });
    t.models.script(
      { toolCalls: [{ toolName: tool.toolName, input: tool.input ?? {} }] },
      { text: 'בוצע' },
    );
    await bot.run(conversation.id, customer.id);
    return {
      customer,
      conversation: await t.prisma.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
      }),
    };
  };

  it('start_booking moves a new lead to WANTS_TO_BOOK, clears the tattoo info and opens an inquiry project', async () => {
    const { conversation, customer } = await turn(
      'NEW',
      { toolName: 'start_booking' },
      { designDescription: 'ישן' },
    );
    expect(conversation.state).toBe('WANTS_TO_BOOK');
    expect(conversation.tattooInfo).toBeNull();
    const project = await t.prisma.project.findFirstOrThrow({
      where: { customerId: customer.id },
    });
    expect(project.stage).toBe('inquiry');
    expect(conversation.activeProjectId).toBe(project.id);
    expect(
      await t.prisma.stateTransition.count({
        where: { entityId: conversation.id, reason: 'start_booking' },
      }),
    ).toBe(1);
  });

  it('start_booking is refused while the conversation is already mid-funnel', async () => {
    const { conversation, customer } = await turn('COLLECTING_INFO', {
      toolName: 'start_booking',
    });
    expect(conversation.state).toBe('COLLECTING_INFO');
    expect(
      await t.prisma.project.count({ where: { customerId: customer.id } }),
    ).toBe(0);
  });

  it('join_waitlist registers the customer and moves the conversation to WAITLIST', async () => {
    const { conversation, customer } = await turn('COLLECTING_INFO', {
      toolName: 'join_waitlist',
      input: {
        staffId: owner.staff.id,
        preferredDate: '2026-12-15',
        notes: 'שישי בבוקר עדיף',
      },
    });
    expect(conversation.state).toBe('WAITLIST');
    const entry = await t.prisma.waitlistEntry.findFirstOrThrow({
      where: { customerId: customer.id },
    });
    expect(entry).toMatchObject({
      preferredStaffId: owner.staff.id,
      status: 'watching',
      source: 'ai_bot',
      notes: 'שישי בבוקר עדיף',
    });
    expect(entry.notBefore).not.toBeNull();
    expect(t.whatsapp.sentText).toHaveLength(1);
  });

  // Nothing matches a waitlist entry to a freed slot (BC-021), so staff must hear of it and nobody is promised a message.
  it('join_waitlist tells staff and promises the customer no automatic message', async () => {
    await turn('COLLECTING_INFO', {
      toolName: 'join_waitlist',
      input: {
        staffId: owner.staff.id,
        preferredDate: '2026-12-15',
        notes: 'שישי בבוקר עדיף',
      },
    });
    const notification = await t.prisma.notification.findFirstOrThrow({
      where: { title: 'בקשה לרשימת המתנה' },
    });
    expect(notification.message).toContain('שישי בבוקר עדיף');
    expect(notification.message).toContain('15.12.2026');
    expect(t.whatsapp.sentText[0]?.body).not.toContain('נשלח לך כאן הודעה');
    expect(t.whatsapp.sentText[0]?.body).toContain('צוות');
  });

  it('flag_earlier_preference tells staff which appointment to bring forward, and the model is told not to promise contact', async () => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    const conversation = await makeConversation(t, customer.id, {
      status: 'bot_active',
      state: 'AWAITING_APPOINTMENT',
    });
    await makeAppointment(t, customer.id, {
      status: 'confirmed',
      staffId: owner.staff.id,
      startTime: new Date(Date.now() + 20 * 86_400_000),
    });
    await makeMessage(t, conversation.id, {
      direction: 'inbound',
      senderType: 'customer',
      body: 'אם מתפנה משהו מוקדם יותר אשמח להקדים',
    });
    t.models.script(
      { toolCalls: [{ toolName: 'flag_earlier_preference', input: {} }] },
      { text: 'רשמתי' },
    );
    await bot.run(conversation.id, customer.id);

    expect(await t.prisma.waitlistEntry.count()).toBe(1);
    expect(
      await t.prisma.notification.count({
        where: { title: 'בקשה להקדים תור' },
      }),
    ).toBe(1);
    const toolResult = JSON.stringify(t.models.calls[1]?.prompt);
    expect(toolResult).toContain('אל תבטיח');
    expect(toolResult).not.toContain('ניצור איתו קשר');
  });
});
