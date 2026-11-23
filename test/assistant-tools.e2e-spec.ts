import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeMessage,
  makeProject,
} from './helpers/factories.js';
import { assistantFor, inDays, ymd } from './helpers/assistant.js';
import {
  addMember,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Assistant read tools and simple commits (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    owner = await bootstrapOwner(t);
  });
  afterAll(() => t.close());

  describe('list_staff (staff.server.test.ts)', () => {
    it('returns every staff member with a resolvable staffId, a Hebrew role label and the active flag', async () => {
      await addMember(t, owner, {
        name: 'מאיה כהן',
        email: 'maya@example.com',
        role: 'staff',
      });
      const { data } = await assistantFor(t, owner).call('list_staff');
      expect(data).toHaveLength(2);
      const maya = data.find((s: { name: string }) => s.name === 'מאיה כהן');
      expect(maya).toMatchObject({ roleLabel: 'איש/אשת צוות', active: true });
      expect(maya.staffId).toBeTruthy();
      expect(
        data.find((s: { role: string }) => s.role === 'owner').roleLabel,
      ).toBe('בעלים');
    });

    it('resolves the right person from a partial or mistyped name, and nobody from a stranger', async () => {
      await addMember(t, owner, {
        name: 'מאיה כהן',
        email: 'maya@example.com',
        role: 'staff',
      });
      await addMember(t, owner, {
        name: 'Dana Levi',
        email: 'dana@example.com',
        role: 'staff',
      });
      const tools = assistantFor(t, owner);
      expect(
        (await tools.call('list_staff', { query: 'dan' })).data[0].name,
      ).toBe('Dana Levi');
      expect(
        (await tools.call('list_staff', { query: 'DANA' })).data[0].name,
      ).toBe('Dana Levi');
      expect(
        (await tools.call('list_staff', { query: 'zzzzzz' })).data,
      ).toEqual([]);
    });
  });

  describe('get_business_summary (analytics.server.test.ts)', () => {
    it('takes deposits from the ledger and counts appointments by status, no-show rate over resolved ones', async () => {
      const customer = await makeCustomer(t);
      const project = await makeProject(t, customer.id);
      const day = inDays(2);
      const confirmed = await makeAppointment(t, customer.id, {
        projectId: project.id,
        startTime: day,
        status: 'confirmed',
        depositAmount: 200,
      });
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        startTime: day,
        status: 'completed',
        finalPrice: 900,
      });
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        startTime: day,
        status: 'no_show',
      });
      await t.prisma.payment.createMany({
        data: [
          {
            projectId: project.id,
            appointmentId: confirmed.id,
            kind: 'deposit',
            method: 'bit',
            amount: 200,
            status: 'verified',
            receivedAt: day,
          },
          {
            projectId: project.id,
            kind: 'refund',
            method: 'bit',
            amount: 50,
            status: 'verified',
            receivedAt: day,
          },
          {
            projectId: project.id,
            appointmentId: confirmed.id,
            kind: 'deposit',
            method: 'bit',
            amount: 999,
            status: 'voided',
            receivedAt: day,
          },
        ],
      });
      const { data } = await assistantFor(t, owner).call(
        'get_business_summary',
        {
          fromDate: ymd(inDays(0)),
          toDate: ymd(inDays(5)),
        },
      );
      expect(data).toMatchObject({
        totalAppointments: 3,
        countsByStatus: { confirmed: 1, completed: 1, no_show: 1 },
        depositRevenueIls: 200,
        collectedRevenueIls: 150,
        billedRevenueIls: 900,
        noShowRatePercent: 50,
      });
    });

    it('handles an empty range without dividing by zero', async () => {
      const { data } = await assistantFor(t, owner).call(
        'get_business_summary',
        {
          fromDate: '2020-01-01',
          toDate: '2020-01-31',
        },
      );
      expect(data).toMatchObject({
        totalAppointments: 0,
        noShowRatePercent: 0,
        collectedRevenueIls: 0,
      });
    });
  });

  describe('customers (customers.server.test.ts)', () => {
    it('add_customer_note prepends a dated header and keeps the old notes beneath, and starts the notes when there are none', async () => {
      const customer = await makeCustomer(t, { notes: 'הערה ישנה' });
      const tools = assistantFor(t, owner);
      await tools.registry.commit(
        'add_customer_note',
        { customerId: customer.id, note: 'חדש' },
        tools.actor,
      );
      const after = await t.prisma.customer.findUniqueOrThrow({
        where: { id: customer.id },
      });
      expect(after.notes).toMatch(/^\[\d{4}-\d{2}-\d{2}\] חדש\n\nהערה ישנה$/);

      const bare = await makeCustomer(t);
      await tools.registry.commit(
        'add_customer_note',
        { customerId: bare.id, note: 'ראשונה' },
        tools.actor,
      );
      expect(
        (await t.prisma.customer.findUniqueOrThrow({ where: { id: bare.id } }))
          .notes,
      ).toMatch(/^\[\d{4}-\d{2}-\d{2}\] ראשונה$/);
    });

    it('the tool only proposes: nothing is written before approval', async () => {
      const customer = await makeCustomer(t);
      const tools = assistantFor(t, owner);
      const out = await tools.call('add_customer_note', {
        customerId: customer.id,
        note: 'x',
      });
      expect(out.status).toBe('pending_approval');
      expect(tools.proposals).toHaveLength(1);
      expect(
        (
          await t.prisma.customer.findUniqueOrThrow({
            where: { id: customer.id },
          })
        ).notes,
      ).toBeNull();
    });

    it('get_customer returns the projects, the conversation and the recent appointments', async () => {
      const customer = await makeCustomer(t, { name: 'דנה', isVip: true });
      await makeConversation(t, customer.id, { state: 'AWAIT_PAYMENT' });
      const project = await makeProject(t, customer.id, {
        title: 'שרוול',
        quoteMin: 1000,
        quoteMax: 2000,
      });
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        kind: 'consultation',
        tattooDescription: 'אריה',
      });
      const { data } = await assistantFor(t, owner).call('get_customer', {
        customerId: customer.id,
      });
      expect(data).toMatchObject({
        name: 'דנה',
        isVip: true,
        conversation: { state: 'AWAIT_PAYMENT' },
        projects: [{ title: 'שרוול' }],
        recentAppointments: [
          {
            kind: 'consultation',
            kindLabel: 'פגישת ייעוץ',
            tattooDescription: 'אריה',
          },
        ],
      });
      expect(
        (
          await assistantFor(t, owner).call('get_customer', {
            customerId: 'nope',
          })
        ).status,
      ).toBe('error');
    });
  });

  describe('payments (payments.server.test.ts)', () => {
    it('list_payments reads the ledger and totals collected, refunded and net', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id, { title: 'ורד' });
      const now = new Date();
      await t.prisma.payment.createMany({
        data: [
          {
            projectId: project.id,
            kind: 'deposit',
            method: 'bit',
            amount: 300,
            status: 'verified',
            receivedAt: now,
          },
          {
            projectId: project.id,
            kind: 'payment',
            method: 'cash',
            amount: 500,
            status: 'verified',
            receivedAt: now,
          },
          {
            projectId: project.id,
            kind: 'refund',
            method: 'bit',
            amount: 100,
            status: 'verified',
            receivedAt: now,
          },
          {
            projectId: project.id,
            kind: 'payment',
            method: 'cash',
            amount: 777,
            status: 'rejected',
            receivedAt: now,
          },
        ],
      });
      const { data, message } = await assistantFor(t, owner).call(
        'list_payments',
        {},
      );
      expect(data.summary).toEqual({
        totalCollected: 800,
        totalRefunded: 100,
        netTotal: 700,
        count: 3,
      });
      expect(data.items[0]).toMatchObject({
        customerName: 'דנה',
        projectTitle: 'ורד',
      });
      expect(message).toContain('נטו: ₪700');
      expect(
        (await assistantFor(t, owner).call('list_payments', { kind: 'refund' }))
          .data.items,
      ).toHaveLength(1);
    });

    it('list_unpaid_deposits lists active appointments without a verified deposit', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id);
      const day = inDays(3);
      const unpaid = await makeAppointment(t, customer.id, {
        projectId: project.id,
        startTime: day,
        status: 'pending',
        depositAmount: 200,
      });
      const paid = await makeAppointment(t, customer.id, {
        projectId: project.id,
        startTime: day,
        status: 'confirmed',
        depositAmount: 200,
      });
      await makeAppointment(t, customer.id, {
        projectId: project.id,
        startTime: day,
        status: 'cancelled',
      });
      await t.prisma.payment.create({
        data: {
          projectId: project.id,
          appointmentId: paid.id,
          kind: 'deposit',
          method: 'bit',
          amount: 200,
          status: 'verified',
        },
      });
      const { data } = await assistantFor(t, owner).call(
        'list_unpaid_deposits',
        {},
      );
      expect(
        data.map((i: { appointmentId: string }) => i.appointmentId),
      ).toEqual([unpaid.id]);
      expect(data[0]).toMatchObject({
        customerName: 'דנה',
        depositAmount: 200,
      });
    });
  });

  describe('conversations (messaging.server.test.ts read tools)', () => {
    it('get_customer_conversation returns the messages oldest first with the 24 h window state', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const conversation = await makeConversation(t, customer.id, {
        whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000),
      });
      await makeMessage(t, conversation.id, {
        body: 'ראשונה',
        timestamp: new Date('2026-06-01T10:00:00Z'),
        seen: true,
      });
      await makeMessage(t, conversation.id, {
        body: 'שנייה',
        timestamp: new Date('2026-06-01T10:05:00Z'),
        seen: false,
      });
      const { data } = await assistantFor(t, owner).call(
        'get_customer_conversation',
        { customerId: customer.id },
      );
      expect(data.messages.map((m: { body: string }) => m.body)).toEqual([
        'ראשונה',
        'שנייה',
      ]);
      expect(data).toMatchObject({
        isWindowOpen: true,
        customerName: 'דנה',
        unreadCount: 1,
      });
      await t.prisma.conversation.update({
        where: { id: conversation.id },
        data: { whatsappWindowExpiresAt: new Date(Date.now() - 1000) },
      });
      expect(
        (
          await assistantFor(t, owner).call('get_customer_conversation', {
            conversationId: conversation.id,
          })
        ).data.isWindowOpen,
      ).toBe(false);
    });

    it('reports a missing conversation as an error the model can read', async () => {
      const out = await assistantFor(t, owner).call(
        'get_customer_conversation',
        { conversationId: 'nope' },
      );
      expect(out).toMatchObject({
        status: 'error',
        message: 'לא נמצאה שיחה עבור הלקוח/ה או המזהה המבוקש.',
      });
    });

    it('list_conversations can show only those that need a person', async () => {
      const quiet = await makeCustomer(t, { name: 'שקט' });
      await makeConversation(t, quiet.id, { state: 'COLLECTING_INFO' });
      const waiting = await makeCustomer(t, { name: 'ממתין' });
      await makeConversation(t, waiting.id, { state: 'AWAIT_PRICE_OFFER' });
      const tools = assistantFor(t, owner);
      expect((await tools.call('list_conversations', {})).data).toHaveLength(2);
      const attention = (
        await tools.call('list_conversations', { needsAttentionOnly: true })
      ).data;
      expect(attention).toHaveLength(1);
      expect(attention[0]).toMatchObject({
        customerName: 'ממתין',
        attentionReason: 'מחכה להצעת מחיר',
      });
    });

    it('search_conversation_messages finds text, optionally for one customer', async () => {
      const a = await makeCustomer(t, { name: 'א' });
      const b = await makeCustomer(t, { name: 'ב' });
      const ca = await makeConversation(t, a.id);
      const cb = await makeConversation(t, b.id);
      await makeMessage(t, ca.id, { body: 'רוצה סקיצה לצמיד' });
      await makeMessage(t, cb.id, { body: 'מה המחיר של סקיצה?' });
      const tools = assistantFor(t, owner);
      expect(
        (await tools.call('search_conversation_messages', { query: 'סקיצה' }))
          .data,
      ).toHaveLength(2);
      const one = (
        await tools.call('search_conversation_messages', {
          query: 'סקיצה',
          customerId: a.id,
        })
      ).data;
      expect(one).toHaveLength(1);
      expect(one[0].customerName).toBe('א');
      expect(
        (
          await tools.call('search_conversation_messages', {
            query: 'סקיצה',
            customerId: 'nope',
          })
        ).status,
      ).toBe('error');
    });
  });
});
