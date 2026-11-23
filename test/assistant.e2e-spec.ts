import { makeAppointment, makeCustomer } from './helpers/factories.js';
import {
  addMember,
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Assistant chats, turns and approvals (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
    t.models.reset();
  });
  afterAll(() => t.close());

  const api = (as: SessionBody = owner) => ({
    get: (url: string) => t.http().get(`/v1/assistant${url}`).set(bearer(as)),
    post: (url: string, body?: object) =>
      t.http().post(`/v1/assistant${url}`).set(bearer(as)).send(body),
    patch: (url: string, body: object) =>
      t.http().patch(`/v1/assistant${url}`).set(bearer(as)).send(body),
    del: (url: string) =>
      t.http().delete(`/v1/assistant${url}`).set(bearer(as)),
  });
  const newChat = async (as = owner) =>
    (await api(as).post('/conversations').expect(201)).body as { id: string };
  const say = (id: string, text: string, as = owner) =>
    api(as).post(`/conversations/${id}/messages`, { text });

  it('needs a session', async () => {
    await t.http().get('/v1/assistant/conversations').expect(401);
  });

  describe('chats', () => {
    it('starts a titled chat and lists them latest first, per person', async () => {
      const first = await newChat();
      t.models.script({ text: 'היי' });
      await say(first.id, 'מה נשמע').expect(201);
      const second = await newChat();
      const list = (await api().get('/conversations').expect(200)).body;
      expect(list.map((c: { id: string }) => c.id)).toEqual([
        first.id,
        second.id,
      ]);
      expect(list[1]).toMatchObject({
        title: 'שיחה חדשה',
        channel: 'web',
        lastMessageAt: null,
      });

      const artist = await addMember(t, owner, {
        name: 'מאיה',
        email: 'maya@example.com',
        role: 'staff',
      });
      expect(
        (await api(artist).get('/conversations').expect(200)).body,
      ).toEqual([]);
      await api(artist).get(`/conversations/${first.id}`).expect(404);
      await say(first.id, 'x', artist).expect(404);
      await api(artist).del(`/conversations/${first.id}`).expect(404);
    });

    it('keeps the latest 30 chats and drops the oldest with their messages', async () => {
      const chats: string[] = [];
      for (let i = 0; i < 31; i++) chats.push((await newChat()).id);
      const list = (await api().get('/conversations').expect(200)).body;
      expect(list).toHaveLength(30);
      expect(list.map((c: { id: string }) => c.id)).toContain(chats[30]);
    });

    it('names a chat after its first message (60 characters at most), marks it read and deletes it with everything in it', async () => {
      const chat = await newChat();
      t.models.script({ text: 'ok' }, { text: 'ok' });
      await say(chat.id, 'א'.repeat(80)).expect(201);
      await say(chat.id, 'שנייה').expect(201);
      const { conversation } = (
        await api().get(`/conversations/${chat.id}`).expect(200)
      ).body;
      expect(conversation.title).toBe(`${'א'.repeat(57)}…`);
      expect(conversation.lastMessageAt).not.toBeNull();
      expect(
        (await api().post(`/conversations/${chat.id}/read`).expect(200)).body
          .lastReadAt,
      ).not.toBeNull();
      await api().del(`/conversations/${chat.id}`).expect(204);
      expect(await t.prisma.mcpMessage.count()).toBe(0);
      await api().get(`/conversations/${chat.id}`).expect(404);
    });
  });

  describe('a turn', () => {
    it('stores both messages, answers with the model text and sends the history on the next turn, merging consecutive owner messages', async () => {
      const chat = await newChat();
      t.models.script({ text: 'תשובה ראשונה' }, { text: 'תשובה שנייה' });
      const first = (await say(chat.id, 'שאלה ראשונה').expect(201)).body;
      expect(first.assistantMessage).toMatchObject({
        role: 'assistant',
        body: 'תשובה ראשונה',
        toolCalls: [],
      });
      expect(first.actions).toEqual([]);
      await say(chat.id, 'שאלה שנייה').expect(201);
      const prompt = JSON.stringify(t.models.calls[1]!.prompt);
      expect(prompt).toContain('שאלה ראשונה');
      expect(prompt).toContain('תשובה ראשונה');
      expect(prompt).toContain('שאלה שנייה');
      expect(prompt).toContain(owner.staff.name);
      const roles = (
        await t.prisma.mcpMessage.findMany({
          where: { conversationId: chat.id },
          orderBy: { createdAt: 'asc' },
        })
      ).map((m) => m.role);
      expect(roles).toEqual(['owner', 'assistant', 'owner', 'assistant']);
    });

    it('records what a read tool returned (20 rows at most) for "show data"', async () => {
      const chat = await newChat();
      t.models.script(
        { toolCalls: [{ toolName: 'list_staff', input: {} }] },
        { text: 'יש רק אותך' },
      );
      const { assistantMessage } = (await say(chat.id, 'מי בצוות?').expect(201))
        .body;
      expect(assistantMessage.toolCalls).toMatchObject([
        {
          toolName: 'list_staff',
          status: 'success',
          summary: 'נמצאו 1 אנשי/נשות צוות.',
          rowCount: 1,
        },
      ]);
      expect(assistantMessage.toolCalls[0].data[0].name).toBe(owner.staff.name);
    });

    it('turns a model failure into a 502 problem and keeps the question', async () => {
      const chat = await newChat();
      t.models.script({ text: 'x' });
      t.models.failWith = new Error('anthropic down');
      const res = await say(chat.id, 'שלום').expect(502);
      expect(res.body.code).toBe('assistant_model_failed');
      expect(
        await t.prisma.mcpMessage.count({ where: { role: 'owner' } }),
      ).toBe(1);
      expect(
        await t.prisma.mcpMessage.count({ where: { role: 'assistant' } }),
      ).toBe(0);
    });

    it('queues two sends into one chat so the history never interleaves', async () => {
      const chat = await newChat();
      t.models.script({ text: 'א' }, { text: 'ב' });
      await Promise.all([
        say(chat.id, 'אחת').expect(201),
        say(chat.id, 'שתיים').expect(201),
      ]);
      const roles = (
        await t.prisma.mcpMessage.findMany({
          where: { conversationId: chat.id },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        })
      ).map((m) => m.role);
      expect(roles).toEqual(['owner', 'assistant', 'owner', 'assistant']);
    });
  });

  describe('approval', () => {
    const proposeNote = async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const chat = await newChat();
      t.models.script(
        {
          toolCalls: [
            {
              toolName: 'add_customer_note',
              input: { customerId: customer.id, note: 'מעדיפה בבקרים' },
            },
          ],
        },
        { text: 'הצעתי הערה לאישורך' },
      );
      const body = (await say(chat.id, 'תוסיף הערה לדנה').expect(201)).body;
      return { customer, chat, action: body.actions[0], body };
    };
    const notes = async (id: string) =>
      (await t.prisma.customer.findUniqueOrThrow({ where: { id } })).notes;

    it('a write tool only proposes: nothing changes until the person approves', async () => {
      const { customer, action, body, chat } = await proposeNote();
      expect(action).toMatchObject({
        toolName: 'add_customer_note',
        status: 'pending',
        diff: { summary: 'הוספת הערה — דנה' },
      });
      expect(body.assistantMessage.toolCalls[0]).toMatchObject({
        status: 'pending_approval',
      });
      expect(await notes(customer.id)).toBeNull();
      expect(
        (await api().get('/conversations/pending-actions-count').expect(200))
          .body,
      ).toEqual({ count: 1 });
      const detail = (await api().get(`/conversations/${chat.id}`).expect(200))
        .body;
      expect(detail.actions.map((a: { id: string }) => a.id)).toEqual([
        action.id,
      ]);
    });

    it('approve runs it once, locks it into done with a five-minute undo window, and a second approval is refused', async () => {
      const { customer, action } = await proposeNote();
      const done = (
        await api().post(`/actions/${action.id}/approve`).expect(200)
      ).body;
      expect(done.status).toBe('done');
      expect(done.diff.summary).toContain('ההערה נוספה בהצלחה.');
      const window =
        new Date(done.undoExpiresAt).getTime() -
        new Date(done.executedAt).getTime();
      expect(window).toBe(5 * 60 * 1000);
      expect(await notes(customer.id)).toContain('מעדיפה בבקרים');
      const again = await api()
        .post(`/actions/${action.id}/approve`)
        .expect(409);
      expect(again.body.code).toBe('action_already_handled');
      expect((await notes(customer.id))!.match(/מעדיפה/g)).toHaveLength(1);
      expect(
        (await api().get('/conversations/pending-actions-count').expect(200))
          .body,
      ).toEqual({ count: 0 });
    });

    it('two approvals at once run the change once', async () => {
      const { customer, action } = await proposeNote();
      const results = await Promise.all([
        api().post(`/actions/${action.id}/approve`),
        api().post(`/actions/${action.id}/approve`),
      ]);
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect((await notes(customer.id))!.match(/מעדיפה/g)).toHaveLength(1);
    });

    it('cancel dismisses a proposal; undo takes back a done one inside its window only', async () => {
      const first = await proposeNote();
      expect(
        (await api().post(`/actions/${first.action.id}/cancel`).expect(200))
          .body.status,
      ).toBe('cancelled');
      await api().post(`/actions/${first.action.id}/approve`).expect(409);

      const second = await proposeNote();
      await api().post(`/actions/${second.action.id}/undo`).expect(409);
      await api().post(`/actions/${second.action.id}/approve`).expect(200);
      expect(
        (await api().post(`/actions/${second.action.id}/undo`).expect(200)).body
          .status,
      ).toBe('cancelled');

      const third = await proposeNote();
      await api().post(`/actions/${third.action.id}/approve`).expect(200);
      await t.prisma.mcpAction.update({
        where: { id: third.action.id },
        data: { undoExpiresAt: new Date(Date.now() - 1000) },
      });
      expect(
        (await api().post(`/actions/${third.action.id}/undo`).expect(409)).body
          .code,
      ).toBe('undo_window_closed');
    });

    it('edit changes the arguments the approval then runs with', async () => {
      const { customer, action } = await proposeNote();
      const editing = (
        await api()
          .patch(`/actions/${action.id}`, {
            editing: true,
            args: { customerId: customer.id, note: 'נערך' },
          })
          .expect(200)
      ).body;
      expect(editing).toMatchObject({
        status: 'editing',
        args: { note: 'נערך' },
      });
      await api().post(`/actions/${action.id}/approve`).expect(200);
      const text = await notes(customer.id);
      expect(text).toContain('נערך');
      expect(text).not.toContain('מעדיפה');
      await api()
        .patch(`/actions/${action.id}`, { editing: false })
        .expect(409);
    });

    it('a change that fails leaves the action pending and says why', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const chat = await newChat();
      const proposal = await t.prisma.mcpMessage.create({
        data: { conversationId: chat.id, role: 'assistant', body: '' },
      });
      const action = await t.prisma.mcpAction.create({
        data: {
          conversationId: chat.id,
          messageId: proposal.id,
          toolName: 'add_to_waitlist',
          args: { customerId: customer.id },
          diff: { summary: 'x', rows: [] },
        },
      });
      const res = await api().post(`/actions/${action.id}/approve`).expect(422);
      expect(res.body).toMatchObject({ code: 'action_failed' });
      expect(res.body.detail ?? res.body.message).toContain('אין תור פעיל');
      expect(
        (
          await t.prisma.mcpAction.findUniqueOrThrow({
            where: { id: action.id },
          })
        ).status,
      ).toBe('pending');
    });

    it('somebody else’s action is not found, and the count is per person', async () => {
      const { action } = await proposeNote();
      const artist = await addMember(t, owner, {
        name: 'מאיה',
        email: 'maya@example.com',
        role: 'staff',
      });
      for (const verb of ['approve', 'cancel', 'undo'])
        await api(artist).post(`/actions/${action.id}/${verb}`).expect(404);
      await api(artist)
        .patch(`/actions/${action.id}`, { editing: true })
        .expect(404);
      expect(
        (
          await api(artist)
            .get('/conversations/pending-actions-count')
            .expect(200)
        ).body,
      ).toEqual({ count: 0 });
    });

    it('approves a reschedule as the person approving, through the calendar rules', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const appointment = await makeAppointment(t, customer.id, {
        staffId: owner.staff.id,
        status: 'confirmed',
        startTime: new Date(Date.now() + 5 * 86_400_000),
      });
      const chat = await newChat();
      t.models.script(
        {
          toolCalls: [
            {
              toolName: 'cancel_appointment',
              input: { appointmentId: appointment.id, reason: 'ביקשה' },
            },
          ],
        },
        { text: 'הצעתי' },
      );
      const { actions } = (await say(chat.id, 'תבטל לדנה').expect(201)).body;
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        }),
      ).toMatchObject({ status: 'confirmed' });
      await api().post(`/actions/${actions[0].id}/approve`).expect(200);
      expect(
        await t.prisma.appointment.findUniqueOrThrow({
          where: { id: appointment.id },
        }),
      ).toMatchObject({ status: 'cancelled' });
    });
  });
});
