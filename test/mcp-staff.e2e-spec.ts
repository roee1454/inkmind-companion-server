import { readFile } from 'node:fs/promises';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { ObjectStorage } from '../src/platform/storage/object-storage.js';
import { inDays, openAllWeek } from './helpers/dates.js';
import { makeAppointment, makeConversation, makeCustomer } from './helpers/factories.js';
import { NO_TOOL, TOOL_OF_ROUTE } from './helpers/staff-parity.js';
import { bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

interface ToolRow {
  name: string;
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: boolean };
}

/** BC-090: an assistant connected with staff access does what a staff member does in the app, through the same services. */
describe('MCP staff access (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let staff: string;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await bootstrapOwner(t);
    await t.app.get(SettingsService).update({ studioName: 'Inkmind', healthDeclarationFormUrl: 'https://forms.example.com/health', botLevel: 'free' });
    await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { workHours: openAllWeek() } });
    staff = await makeToken({ access: 'staff' });
  });
  afterAll(() => t.close());

  const makeToken = async (body: object) => {
    const res = await t.http().post('/v1/access-tokens').set(bearer(owner)).send({ name: 'סוכן', ...body }).expect(201);
    return res.body.token as string;
  };
  const rpc = (token: string, method: string, params: object = {}) =>
    t
      .http()
      .post('/v1/mcp')
      .set('Accept', 'application/json, text/event-stream')
      .set('Authorization', `Bearer ${token}`)
      .send({ jsonrpc: '2.0', id: 1, method, params });
  const tools = async (token: string) => (await rpc(token, 'tools/list').expect(200)).body.result.tools as ToolRow[];
  const raw = async (name: string, args: object = {}, token = staff) =>
    (await rpc(token, 'tools/call', { name, arguments: args }).expect(200)).body.result as { isError?: boolean; content: { type: string; text?: string; mimeType?: string; data?: string }[] };
  const call = async (name: string, args: object = {}) => {
    const result = await raw(name, args);
    if (result.isError) throw new Error(result.content[0]!.text);
    return JSON.parse(result.content[0]!.text!);
  };
  const refusal = async (name: string, args: object) => {
    const result = await raw(name, args);
    expect(result.isError).toBe(true);
    return JSON.parse(result.content[0]!.text!).code as string;
  };

  const request = async (data: object) => {
    const c = await makeCustomer(t, { name: 'דנה' });
    const conv = await makeConversation(t, c.id, { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) });
    return t.prisma.bookingRequest.create({
      data: { customerId: c.id, conversationId: conv.id, kind: 'session', staffId: owner.staff.id, details: { description: 'ורד', placement: 'אמה', size: 8 }, ...data },
    });
  };

  describe('what is offered', () => {
    it('every route of the app has a tool that does the same, or a reason it has none', async () => {
      const api = JSON.parse(await readFile('openapi.json', 'utf8')) as { paths: Record<string, object> };
      const routes = Object.entries(api.paths).flatMap(([path, methods]) => Object.keys(methods).map((m) => `${m.toUpperCase()} ${path}`));
      expect(routes.filter((r) => !(r in TOOL_OF_ROUTE) && !(r in NO_TOOL))).toEqual([]);
      expect([...Object.keys(TOOL_OF_ROUTE), ...Object.keys(NO_TOOL)].filter((r) => !routes.includes(r))).toEqual([]);

      const offered = (await tools(staff)).map((x) => x.name);
      expect(Object.values(TOOL_OF_ROUTE).flat().filter((name) => !offered.includes(name))).toEqual([]);
    });

    it('a token made without choosing only looks: no tool that acts exists for it', async () => {
      const read = await makeToken({});
      const forRead = await tools(read);
      expect(forRead.every((x) => x.annotations.readOnlyHint)).toBe(true);
      const acting = (await tools(staff)).filter((x) => !x.annotations.readOnlyHint).map((x) => x.name);
      expect(acting).toEqual(expect.arrayContaining(['give_estimate', 'send_to_consultation', 'approve_booking', 'send_message']));

      const r = await request({ state: 'awaiting_estimate' });
      const res = await raw('send_to_consultation', { requestId: r.id }, read);
      expect(res.isError).toBe(true);
      expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ state: 'awaiting_estimate' });
    });

    it('marks what reaches the customer and what cannot be undone, so a client can ask first', async () => {
      const by = new Map((await tools(staff)).map((x) => [x.name, x.annotations]));
      expect(by.get('send_message')).toMatchObject({ readOnlyHint: false, openWorldHint: true });
      expect(by.get('update_project')).toMatchObject({ readOnlyHint: false, openWorldHint: false });
      expect(by.get('delete_time_block')).toMatchObject({ destructiveHint: true });
      expect(by.get('remove_from_waitlist')).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    });

    it('the list of tokens says what each may do', async () => {
      await makeToken({});
      const list = await t.http().get('/v1/access-tokens').set(bearer(owner)).expect(200);
      expect(list.body.map((x: { access: string }) => x.access)).toEqual(['read', 'staff']);
      await t.http().post('/v1/access-tokens').set(bearer(owner)).send({ name: 'x', access: 'admin' }).expect(400);
    });
  });

  describe('decisions', () => {
    it('prices a tattoo: the card is listed, the range reaches the customer, and a second answer is refused', async () => {
      const r = await request({ state: 'awaiting_estimate' });
      expect((await call('list_decision_cards')).cards).toMatchObject([{ kind: 'estimate', entityId: r.id, customerName: 'דנה' }]);

      t.models.phrasings.push('מתי נוח לך?');
      const answer = await call('give_estimate', { requestId: r.id, priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200 });
      expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({
        state: 'choosing_slot',
        estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200, sessions: 1 },
      });
      expect(t.whatsapp.sentText[0]!.body).toContain('800-1200 ₪');
      // The agent sees what the customer was told without another call.
      expect(answer).toMatchObject({ done: true, conversationId: r.conversationId, recent: [{ body: expect.stringContaining('800-1200 ₪') }, { body: 'מתי נוח לך?' }] });

      expect(await refusal('give_estimate', { requestId: r.id, priceMin: 1, priceMax: 2, durationMinutes: 60, deposit: 0 })).toBeTruthy();
    });

    it('refuses a range that is upside down, before anything is said', async () => {
      const r = await request({ state: 'awaiting_estimate' });
      expect(await refusal('give_estimate', { requestId: r.id, priceMin: 1200, priceMax: 800, durationMinutes: 180, deposit: 200 })).toBe('validation_failed');
      expect(t.whatsapp.sentText).toEqual([]);
    });

    it('sends a tattoo that cannot be priced to a consultation', async () => {
      const r = await request({ state: 'awaiting_estimate' });
      t.models.phrasings.push('כדאי להתחיל בפגישת ייעוץ. מתי נוח לך?');
      await call('send_to_consultation', { requestId: r.id });
      expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ kind: 'consultation' });
      expect(t.whatsapp.sentText.length).toBeGreaterThan(0);
    });

    it('approves a time: the appointment is held and the health form goes out', async () => {
      const r = await request({ state: 'awaiting_staff', softHold: true, proposedStart: inDays(10), estimate: { priceMin: 800, priceMax: 1200, durationMinutes: 180, deposit: 200, sessions: 1 } });
      const free = await call('find_free_slots', { staffId: owner.staff.id, from: inDays(10).toISOString().slice(0, 10), days: 1, durationMinutes: 180, requestId: r.id });
      expect(JSON.stringify(free)).toContain('T');
      await call('approve_booking', { requestId: r.id });
      const after = await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: r.id } });
      expect(after).toMatchObject({ state: 'approved' });
      expect(await t.prisma.appointment.count({ where: { id: after.appointmentId! } })).toBe(1);
      expect(t.whatsapp.sentText[0]!.body).toContain('https://forms.example.com/health');
    });

    it('refuses a time with its own words, which are required', async () => {
      const r = await request({ state: 'awaiting_staff', softHold: true, proposedStart: inDays(10) });
      expect(await refusal('reject_booking_time', { requestId: r.id, reason: 'other' })).toBe('bot_card_action_invalid');
      t.models.phrasings.push('מתי עוד נוח לך?');
      await call('reject_booking_time', { requestId: r.id, reason: 'other', text: 'רואי בחופש באותו שבוע' });
      expect(t.whatsapp.sentText[0]!.body).toContain('רואי בחופש באותו שבוע');
    });

    it('shows the inspiration pictures of a card as images', async () => {
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
      await t.app.get(ObjectStorage).put('messages/wamid.A/rose.png', png, 'image/png');
      const r = await request({ state: 'awaiting_estimate', details: { description: 'ורד', references: ['messages/wamid.A/rose.png'] } });
      const { content } = await raw('view_card_pictures', { kind: 'estimate', entityId: r.id });
      expect(content[0]!.text).toContain('rose.png');
      expect(content[1]).toMatchObject({ type: 'image', mimeType: 'image/png', data: png.toString('base64') });
    });
  });

  describe('conversations', () => {
    const open = async (data: Parameters<typeof makeConversation>[2] = {}) => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      return makeConversation(t, customer.id, { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000), ...data });
    };

    it('writes to the customer as the member, takes the conversation, and gives it back', async () => {
      const c = await open();
      const message = await call('send_message', { conversationId: c.id, body: 'היי דנה' });
      expect(message).toMatchObject({ senderType: 'staff', body: 'היי דנה' });
      expect(await t.prisma.message.findUniqueOrThrow({ where: { id: message.id } })).toMatchObject({ senderStaffId: owner.staff.id });
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.id } })).control).toBe('staff');
      await call('give_back_to_bot', { conversationId: c.id, triggerTurn: false });
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.id } })).control).toBe('bot');
    });

    it('blocks and unblocks, pauses, and sets the level and the language of one conversation', async () => {
      const c = await open();
      const row = () => t.prisma.conversation.findUniqueOrThrow({ where: { id: c.id } });
      await call('block_customer', { conversationId: c.id });
      expect((await row()).control).toBe('blocked');
      await call('unblock_customer', { conversationId: c.id });
      await call('pause_bot', { conversationId: c.id, until: inDays(1).toISOString() });
      expect((await row()).control).toBe('paused');
      expect(await call('set_conversation_bot_level', { conversationId: c.id, level: 'supervised' })).toEqual({ level: 'supervised' });
      expect(await call('set_conversation_language', { conversationId: c.id, language: 'en' })).toEqual({ language: 'en' });
    });
  });

  describe('the calendar, customers and projects', () => {
    it('books, moves and closes a session, with the same rules as the app', async () => {
      const customer = await call('create_customer', { phone: '0501234567', name: 'נועה' });
      const booked = await call('create_appointment', { customerId: customer.id, staffId: owner.staff.id, startTime: inDays(3).toISOString(), durationMinutes: 120, status: 'confirmed' });
      const moved = await call('update_appointment', { appointmentId: booked.id, startTime: inDays(4).toISOString() });
      expect(moved.startTime).toBe(inDays(4).toISOString());
      expect(await refusal('update_appointment', { appointmentId: booked.id, status: 'completed' })).toBeTruthy();

      await t.prisma.appointment.update({ where: { id: booked.id }, data: { startTime: inDays(-1) } });
      await call('close_session', { appointmentId: booked.id, finalPrice: 900, chargeWaived: false, payments: [{ method: 'cash', amount: 900 }], completesProject: true });
      expect(await call('get_project', { id: booked.projectId })).toMatchObject({ stage: 'completed' });
      await call('reopen_project', { projectId: booked.projectId });
      expect(await call('update_project', { projectId: booked.projectId, title: 'שרוול' })).toMatchObject({ title: 'שרוול' });
    });

    it('files an appointment under a new project', async () => {
      const customer = await makeCustomer(t, {});
      const a = await makeAppointment(t, customer.id, { staffId: owner.staff.id });
      const { projectId } = await call('move_appointment_to_project', { appointmentId: a.id, projectId: 'new' });
      expect(projectId).not.toBe(a.projectId);
    });

    it('blocks time and frees it; a block that ends before it starts is refused', async () => {
      const block = { staffId: owner.staff.id, startTime: inDays(2).toISOString(), endTime: inDays(3).toISOString() };
      expect(await refusal('create_time_block', { ...block, endTime: inDays(1).toISOString() })).toBe('validation_failed');
      const made = await call('create_time_block', block);
      await call('delete_time_block', { id: made.id });
      expect(await call('list_time_blocks')).toEqual([]);
    });

    it('BC-151: takes an entry off the waitlist, under the member’s name', async () => {
      const customer = await makeCustomer(t, {});
      const entry = await t.prisma.waitlistEntry.create({ data: { customerId: customer.id, source: 'ai_bot', wantedStart: inDays(5) } });
      expect(await call('remove_from_waitlist', { entryId: entry.id })).toEqual({ done: true });
      expect((await call('list_waitlist')).entries).toEqual([]);
      const left = await t.prisma.stateTransition.findFirstOrThrow({ where: { entity: 'waitlist', entityId: entry.id, event: 'left' } });
      expect(left.actor).toBe(`staff:${owner.staff.id}`);
      expect(await refusal('remove_from_waitlist', { entryId: entry.id })).toBe('waitlist_entry_not_waiting');
    });

    it('changes the member’s own hours and never a role', async () => {
      const hours = [{ dayOfWeek: 1, startTime: '10:00', endTime: '14:00' }];
      expect(await call('update_my_profile', { workHours: hours, role: 'staff' })).toMatchObject({ workHours: hours, role: 'owner' });
    });

    it('needs exactly one choice to clear notifications', async () => {
      expect(await refusal('delete_notifications', {})).toBe('validation_failed');
      expect(await call('delete_notifications', { all: true })).toEqual({ affected: expect.any(Number) });
    });

    it('answers every other read tool of the app', async () => {
      for (const name of ['get_pipeline', 'list_waitlist', 'list_faq', 'list_holidays', 'list_closures', 'get_policies', 'get_bot_settings', 'get_my_profile', 'list_notifications', 'list_parked_questions'])
        expect(await call(name), name).toBeTruthy();
    });
  });
});
