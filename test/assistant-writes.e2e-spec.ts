import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import {
  makeAppointment,
  makeConversation,
  makeCustomer,
  makeProject,
} from './helpers/factories.js';
import { assistantFor } from './helpers/assistant.js';
import {
  addMember,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

describe('Assistant projects, messaging and approval routing (e2e)', () => {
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

  describe('projects (projects.server.test.ts)', () => {
    const seed = async () => {
      const a = await makeCustomer(t, {
        name: 'דנה כהן',
        phone: '+972501110001',
      });
      const b = await makeCustomer(t, {
        name: 'משה לוי',
        phone: '+972501110002',
      });
      const pa = await makeProject(t, a.id, {
        title: 'שרוול אריה',
        stage: 'quoted',
        quoteMin: 1000,
        quoteMax: 2000,
        primaryStaffId: owner.staff.id,
      });
      const pb = await makeProject(t, b.id, { title: 'ורד', stage: 'inquiry' });
      return { a, b, pa, pb };
    };

    it('search_projects returns everything with no query, and filters by name, title, stage and staff', async () => {
      const { pa, pb } = await seed();
      const tools = assistantFor(t, owner);
      const ids = async (input: Record<string, unknown>) =>
        (await tools.call('search_projects', input)).data
          .map((p: { projectId: string }) => p.projectId)
          .sort();
      expect(await ids({})).toEqual([pa.id, pb.id].sort());
      expect(await ids({ query: 'דנה' })).toEqual([pa.id]);
      expect(await ids({ query: 'ורד' })).toEqual([pb.id]);
      expect(await ids({ query: '0501110002' })).toEqual([pb.id]);
      expect(await ids({ stage: 'inquiry' })).toEqual([pb.id]);
      expect(await ids({ staffId: owner.staff.id })).toEqual([pa.id]);
      const first = (await tools.call('search_projects', { query: 'שרוול' }))
        .data[0];
      expect(first).toMatchObject({
        stageLabel: 'נשלחה הצעת מחיר',
        quote: '₪1000–₪2000',
        progress: 'טרם החלו סשנים',
        artistName: owner.staff.name,
      });
    });

    it('get_project returns the details with the timeline, and an error the model can read for a missing one', async () => {
      const { a, pa } = await seed();
      await makeAppointment(t, a.id, {
        projectId: pa.id,
        kind: 'consultation',
        status: 'completed',
        startTime: new Date('2026-06-01T10:00:00Z'),
      });
      await makeAppointment(t, a.id, {
        projectId: pa.id,
        kind: 'session',
        status: 'confirmed',
        startTime: new Date('2026-06-10T10:00:00Z'),
      });
      const tools = assistantFor(t, owner);
      const { data } = await tools.call('get_project', { projectId: pa.id });
      expect(data).toMatchObject({
        title: 'שרוול אריה',
        quoteMin: 1000,
        estimatedSessions: null,
      });
      expect(
        data.timeline.map(
          (e: { kind: string; sessionNumber: number | null }) => [
            e.kind,
            e.sessionNumber,
          ],
        ),
      ).toEqual([
        ['consultation', null],
        ['session', 1],
      ]);
      expect(
        await tools.call('get_project', { projectId: 'nope' }),
      ).toMatchObject({
        status: 'error',
        message: 'הפרויקט כבר לא קיים. רעננו את הדף.',
      });
    });

    it('update_project_stage needs a reason to mark lost, and shows the action in the diff', async () => {
      const { pa } = await seed();
      const tools = assistantFor(t, owner);
      expect(
        (
          await tools.call('update_project_stage', {
            projectId: pa.id,
            action: 'mark_lost',
          })
        ).message,
      ).toContain('סיבת אובדן');
      expect(
        (
          await tools.call('update_project_stage', {
            projectId: pa.id,
            action: 'reopen',
            note: 'חזרה',
          })
        ).status,
      ).toBe('pending_approval');
      expect(tools.proposals[0]!.diff).toMatchObject({
        summary: 'עדכון שלב פרויקט — שרוול אריה (דנה כהן)',
        rows: [
          { label: 'פעולה', before: 'נשלחה הצעת מחיר', after: 'פתיחה מחדש' },
          { label: 'הערה', after: 'חזרה' },
        ],
      });
    });

    it('commits mark_lost, reopen and complete_manually through the project service as the approver', async () => {
      const { pa } = await seed();
      const tools = assistantFor(t, owner);
      const stage = async () =>
        await t.prisma.project.findUniqueOrThrow({ where: { id: pa.id } });
      expect(
        await tools.registry.commit(
          'update_project_stage',
          {
            projectId: pa.id,
            action: 'mark_lost',
            reason: 'price',
            note: 'יקר',
          },
          tools.actor,
        ),
      ).toBe('הפרויקט סומן כאבוד בהצלחה.');
      expect(await stage()).toMatchObject({
        stage: 'lost',
        lostReason: 'price',
        lostNote: 'יקר',
      });
      expect(
        await tools.registry.commit(
          'update_project_stage',
          { projectId: pa.id, action: 'reopen' },
          tools.actor,
        ),
      ).toBe('הפרויקט נפתח מחדש בהצלחה.');
      expect((await stage()).stage).not.toBe('lost');
      expect(
        await tools.registry.commit(
          'update_project_stage',
          { projectId: pa.id, action: 'complete_manually' },
          tools.actor,
        ),
      ).toBe('הפרויקט סומן כהושלם בהצלחה.');
      expect((await stage()).stage).toBe('completed');
      await expect(
        tools.registry.commit(
          'update_project_stage',
          { projectId: pa.id, action: 'mark_lost' },
          tools.actor,
        ),
      ).rejects.toThrow('סיבת אובדן חסרה');
    });

    it('an artist cannot manage somebody else’s project through the assistant', async () => {
      const { pa } = await seed();
      const artist = await addMember(t, owner, {
        name: 'מאיה',
        email: 'maya@example.com',
        role: 'staff',
      });
      const tools = assistantFor(t, artist);
      await expect(
        tools.registry.commit(
          'update_project_stage',
          { projectId: pa.id, action: 'complete_manually' },
          tools.actor,
        ),
      ).rejects.toMatchObject({ status: 403 });
    });
  });

  describe('messaging writes (messaging.server.test.ts, cluster8 bug 49)', () => {
    const proposals = [
      'send_reminder',
      'send_update_message',
      'request_review',
    ] as const;

    it.each(proposals)(
      '%s proposes with the text in the diff and sends nothing',
      async (name) => {
        const customer = await makeCustomer(t, { name: 'דנה' });
        const tools = assistantFor(t, owner);
        const out = await tools.call(name, {
          customerId: customer.id,
          text: 'שלום דנה',
        });
        expect(out.status).toBe('pending_approval');
        expect(tools.proposals[0]!.diff.rows[0]).toMatchObject({
          label: 'תוכן ההודעה',
          after: 'שלום דנה',
        });
        expect(t.whatsapp.sentText).toEqual([]);
      },
    );

    it('request_review has a default text', async () => {
      const customer = await makeCustomer(t);
      const tools = assistantFor(t, owner);
      await tools.call('request_review', { customerId: customer.id });
      expect(tools.proposals[0]!.diff.rows[0]!.after).toContain('ביקורת');
    });

    it('sends, stores the message as staff and keeps the conversation current', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const conversation = await makeConversation(t, customer.id, {
        status: 'bot_active',
      });
      const tools = assistantFor(t, owner);
      expect(
        await tools.registry.commit(
          'send_update_message',
          { customerId: customer.id, text: 'התור עבר' },
          tools.actor,
        ),
      ).toBe('ההודעה נשלחה בהצלחה.');
      expect(t.whatsapp.sentText).toMatchObject([
        { to: customer.phone, body: 'התור עבר' },
      ]);
      const message = await t.prisma.message.findFirstOrThrow({
        where: { conversationId: conversation.id },
      });
      expect(message).toMatchObject({
        direction: 'outbound',
        senderType: 'staff',
        senderStaffId: owner.staff.id,
        body: 'התור עבר',
        seen: true,
      });
      expect(
        (
          await t.prisma.conversation.findUniqueOrThrow({
            where: { id: conversation.id },
          })
        ).lastMessageAt,
      ).not.toBeNull();
    });

    it('opens a conversation for a customer who has none, only after WhatsApp accepted the message', async () => {
      const customer = await makeCustomer(t);
      const tools = assistantFor(t, owner);
      t.whatsapp.failSendWith = new WhatsAppApiError(
        'Re-engagement message',
        131047,
        'x',
        400,
      );
      await expect(
        tools.registry.commit(
          'send_reminder',
          { customerId: customer.id, text: 'היי' },
          tools.actor,
        ),
      ).rejects.toThrow('מחוץ לחלון 24 השעות');
      expect(await t.prisma.conversation.count()).toBe(0);

      t.whatsapp.failSendWith = null;
      await tools.registry.commit(
        'send_reminder',
        { customerId: customer.id, text: 'היי' },
        tools.actor,
      );
      const conversation = await t.prisma.conversation.findFirstOrThrow({
        where: { customerId: customer.id },
      });
      expect(conversation).toMatchObject({
        state: 'COLLECTING_INFO',
        status: 'staff_handling',
      });
      expect(
        await t.prisma.stateTransition.count({
          where: {
            entityId: conversation.id,
            reason: 'mcp_started_conversation',
          },
        }),
      ).toBe(1);
      expect(
        await t.prisma.message.count({
          where: { conversationId: conversation.id },
        }),
      ).toBe(1);
    });

    it('refuses to even propose for a customer without a phone number', async () => {
      const customer = await t.prisma.customer.create({ data: { phone: '' } });
      const out = await assistantFor(t, owner).call('send_reminder', {
        customerId: customer.id,
        text: 'x',
      });
      expect(out).toMatchObject({
        status: 'error',
        message: 'ללקוח/ה הזה/ו אין מספר טלפון שמור.',
      });
    });
  });

  describe('approval routing (approval.test.ts, tool-registration.test.ts)', () => {
    it('routes every registered write tool to a commit handler, never the fallback', async () => {
      const { registry, actor } = assistantFor(t, owner);
      for (const name of registry.writeToolNames) {
        const error = await registry
          .commit(name, {}, actor)
          .catch((e: Error) => e);
        expect(String(error)).not.toContain('No commit handler');
      }
    });

    it('throws the fallback error for an unregistered tool name', () => {
      const { registry, actor } = assistantFor(t, owner);
      expect(() => registry.commit('definitely_not_a_tool', {}, actor)).toThrow(
        'No commit handler registered',
      );
    });

    it('every write tool the model can call is a write tool, and only write tools need approval', () => {
      const { registry, actor } = assistantFor(t, owner);
      const tools = registry.build({ actor, proposals: [] });
      const writes = [...registry.writeToolNames].filter((n) => n in tools);
      expect(writes.sort()).toEqual([
        'add_customer_note',
        'add_to_waitlist',
        'block_artist_time',
        'cancel_appointment',
        'close_session',
        'create_appointment',
        'mark_appointment_status',
        'remove_from_waitlist',
        'request_review',
        'reschedule_appointment',
        'send_reminder',
        'send_update_message',
        'update_project_stage',
      ]);
      expect(registry.requiresApproval('list_staff')).toBe(false);
      expect(registry.requiresApproval('record_waitlist_response')).toBe(false);
      expect(registry.requiresApproval('offer_waitlist_slot')).toBe(true);
    });

    it('every tool the prompt names exists', async () => {
      const { buildAssistantSystemPrompt } =
        await import('../src/flows/assistant/assistant-prompts.rules.js');
      const { registry, actor } = assistantFor(t, owner);
      const names = new Set([
        ...Object.keys(registry.build({ actor, proposals: [] })),
        'offer_waitlist_slot',
      ]);
      const mentioned =
        buildAssistantSystemPrompt({ staffName: 'x' }).match(
          /\b[a-z]+(?:_[a-z]+)+\b/g,
        ) ?? [];
      const toolLike = mentioned.filter(
        (m) =>
          !['allowException', 'staff_id'].includes(m) &&
          !m.startsWith('consultation_') &&
          !['in_progress', 'consultation_done'].includes(m),
      );
      for (const name of new Set(toolLike)) {
        if (
          [
            'mark_lost',
            'complete_manually',
            'consultation_scheduled',
            'touch_up',
          ].includes(name)
        )
          continue;
        expect(names.has(name), name).toBe(true);
      }
    });
  });
});
