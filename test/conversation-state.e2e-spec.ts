import { ConversationStateService } from '../src/modules/conversation-state/conversation-state.service.js';
import {
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import {
  createTestApp,
  resetDatabase,
  type TestApp,
} from './helpers/test-app.js';
import type { ConversationState } from '../src/generated/prisma/enums.js';

describe('Conversation state machine (e2e)', () => {
  let t: TestApp;
  let machine: ConversationStateService;

  beforeAll(async () => {
    t = await createTestApp();
    machine = t.app.get(ConversationStateService);
  });
  beforeEach(() => resetDatabase(t));
  afterAll(() => t.close());

  const conversationIn = async (state: ConversationState) => {
    const customer = await makeCustomer(t);
    return makeConversation(t, customer.id, { state });
  };
  const rows = (id: string) =>
    t.prisma.stateTransition.findMany({
      where: { entity: 'conversations', entityId: id },
      orderBy: { createdAt: 'asc' },
    });

  it('applies a legal move with extra fields in one write and logs it', async () => {
    const conversation = await conversationIn('COLLECTING_INFO');
    const { from } = await machine.transition(
      conversation.id,
      'AWAIT_PRICE_OFFER',
      {
        actor: 'bot',
        reason: 'test',
        extra: { tattooInfo: { x: 1 } },
      },
    );
    expect(from).toBe('COLLECTING_INFO');
    expect(
      await t.prisma.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
      }),
    ).toMatchObject({
      state: 'AWAIT_PRICE_OFFER',
      tattooInfo: { x: 1 },
    });
    expect(await rows(conversation.id)).toMatchObject([
      {
        from: 'COLLECTING_INFO',
        to: 'AWAIT_PRICE_OFFER',
        actor: 'bot',
        reason: 'test',
        outcome: 'APPLIED',
      },
    ]);
  });

  it('rejects the funnel corruptions it exists to stop, logs them as REJECTED and tells staff', async () => {
    const cases: [ConversationState, ConversationState][] = [
      ['COMPLETED', 'AWAIT_PAYMENT'],
      ['NEW', 'AWAIT_FINAL_CONFIRMATION'],
      ['AWAIT_NPS_SCORE', 'COLLECTING_INFO'],
      ['COLLECTING_INFO', 'AWAITING_APPOINTMENT'],
    ];
    for (const [from, to] of cases) {
      await resetDatabase(t);
      const conversation = await conversationIn(from);
      await expect(
        machine.transition(conversation.id, to, {
          actor: 'bot',
          reason: 'test',
        }),
      ).rejects.toMatchObject({
        response: { code: 'invalid_state_transition' },
      });
      expect(
        (
          await t.prisma.conversation.findUniqueOrThrow({
            where: { id: conversation.id },
          })
        ).state,
      ).toBe(from);
      expect(await rows(conversation.id)).toMatchObject([
        { from, to, outcome: 'REJECTED' },
      ]);
      expect(
        await t.prisma.notification.count({ where: { type: 'error' } }),
      ).toBe(1);
    }
  });

  it('treats a move to the same state as an idempotent no-op that still writes extra fields', async () => {
    const conversation = await conversationIn('AWAIT_PAYMENT');
    await machine.transition(conversation.id, 'AWAIT_PAYMENT', {
      actor: 'staff',
      reason: 'requote',
      extra: { staffCallReason: 'complaint' },
    });
    expect(
      (
        await t.prisma.conversation.findUniqueOrThrow({
          where: { id: conversation.id },
        })
      ).staffCallReason,
    ).toBe('complaint');
    expect(await rows(conversation.id)).toHaveLength(0);
  });

  it('lets staff reopen payment from a booked appointment and marks it as an override', async () => {
    const conversation = await conversationIn('AWAITING_APPOINTMENT');
    await machine.transition(conversation.id, 'AWAIT_PAYMENT', {
      actor: 'staff',
      reason: 'staff_quote_adjustment',
    });
    expect(await rows(conversation.id)).toMatchObject([
      {
        from: 'AWAITING_APPOINTMENT',
        to: 'AWAIT_PAYMENT',
        actor: 'staff',
        meta: { override: true },
      },
    ]);
    // the same move by the bot is refused
    const other = await conversationIn('AWAITING_APPOINTMENT');
    await expect(
      machine.transition(other.id, 'AWAIT_PAYMENT', {
        actor: 'bot',
        reason: 'x',
      }),
    ).rejects.toBeDefined();
  });

  it('detaches the active project when the funnel completes', async () => {
    const customer = await makeCustomer(t);
    const project = await makeProject(t, customer.id);
    const conversation = await makeConversation(t, customer.id, {
      state: 'AWAITING_APPOINTMENT',
      activeProjectId: project.id,
    });
    await machine.transition(conversation.id, 'COMPLETED', {
      actor: 'system',
      reason: 'done',
    });
    expect(
      (
        await t.prisma.conversation.findUniqueOrThrow({
          where: { id: conversation.id },
        })
      ).activeProjectId,
    ).toBeNull();
  });

  it('answers 404 for a conversation that is not there, and rolls back with the caller transaction', async () => {
    await expect(
      machine.transition('nope', 'NEW', { actor: 'system', reason: 'x' }),
    ).rejects.toMatchObject({
      response: { code: 'conversation_not_found' },
    });
    const conversation = await conversationIn('NEW');
    await t.prisma
      .$transaction(async (tx) => {
        await machine.transition(
          conversation.id,
          'WANTS_TO_BOOK',
          { actor: 'bot', reason: 'x' },
          tx,
        );
        throw new Error('abort');
      })
      .catch(() => null);
    expect(
      (
        await t.prisma.conversation.findUniqueOrThrow({
          where: { id: conversation.id },
        })
      ).state,
    ).toBe('NEW');
    expect(await rows(conversation.id)).toHaveLength(0);
  });

  it('reports when the conversation entered its current state', async () => {
    const conversation = await conversationIn('NEW');
    expect(await machine.stateEnteredAt(conversation.id)).toBeNull();
    await machine.transition(conversation.id, 'WANTS_TO_BOOK', {
      actor: 'bot',
      reason: 'x',
    });
    expect(await machine.stateEnteredAt(conversation.id)).toBeInstanceOf(Date);
  });
});
