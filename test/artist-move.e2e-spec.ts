import { OutboxService } from '../src/platform/outbox/outbox.service.js';
import { signOAuthState } from '../src/integrations/google-calendar/google-oauth-state.js';
import { inDays, openAllWeek, ymd } from './helpers/dates.js';
import { makeAppointment, makeConversation, makeCustomer, makeProject } from './helpers/factories.js';
import { addMember, bearer, bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const at = (days: number, hhmm: string) => new Date(`${ymd(inDays(days))}T${hhmm}:00`);

/** BC-130 and BC-131: an appointment, or a whole project, handed to another artist. */
describe('Moving to another artist (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;
  let roy: SessionBody;
  let maya: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.google.reset();
    owner = await bootstrapOwner(t);
    roy = await addMember(t, owner, { name: 'רועי', email: 'roy@example.com' });
    maya = await addMember(t, owner, { name: 'מאיה', email: 'maya@example.com' });
    await t.prisma.staff.updateMany({ data: { workHours: openAllWeek() } });
  });
  afterAll(() => t.close());

  const booked = async (extra: Parameters<typeof makeAppointment>[2] = {}, customerId?: string) => {
    const customer = customerId ?? (await makeCustomer(t, { name: 'דנה' })).id;
    const project = extra.projectId ?? (await makeProject(t, customer, { title: 'שרוול', primaryStaffId: roy.staff.id })).id;
    return makeAppointment(t, customer, { staffId: roy.staff.id, status: 'confirmed', startTime: at(5, '14:00'), durationMinutes: 120, depositAmount: 0, ...extra, projectId: project });
  };
  const reload = (id: string) => t.prisma.appointment.findUniqueOrThrow({ where: { id } });
  const patch = (id: string, body: object, as = owner) => t.http().patch(`/v1/appointments/${id}`).set(bearer(as)).send(body);
  const move = (id: string, body: object, as = owner) => t.http().post(`/v1/appointments/${id}/artist`).set(bearer(as)).send(body);
  const moveProject = (id: string, body: object, as = owner) => t.http().post(`/v1/projects/${id}/artist`).set(bearer(as)).send(body);
  /** Without the Google sync's own notices (an artist with no calendar connected gets one on every push). */
  const notices = async () => (await t.prisma.notification.findMany({ where: { title: { not: 'שגיאת סנכרון ליומן גוגל' } }, orderBy: { createdAt: 'asc' } })).map((n) => n.message);
  /** Each artist's calendar has its own access token, so an event says whose calendar it is in. */
  const connect = (staff: SessionBody, code: string) =>
    t
      .http()
      .get(`/v1/google-calendar/oauth/callback?code=${code}&state=${encodeURIComponent(signOAuthState(staff.staff.id, process.env.JWT_SECRET ?? ''))}`)
      .expect(302);
  const calendars = () => [...t.google.events.values()].map((e) => e.accessToken);
  const talking = (customerId: string, data: object = {}) => makeConversation(t, customerId, { whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000), ...data });

  describe('the appointment (BC-130, any way its artist changes)', () => {
    it('goes to a free artist: the team reads who had it and who has it, and the log keeps both', async () => {
      const a = await booked();
      const res = await patch(a.id, { staffId: maya.staff.id }).expect(200);
      expect(res.body).toMatchObject({ staffId: maya.staff.id, staffName: 'מאיה', isException: false });
      expect((await notices()).at(-1)).toMatch(/^התור של דנה ב-\d{2}\/\d{2}\/\d{4} בשעה 14:00 עבר מרועי למאיה\.$/u);
      const log = await t.prisma.stateTransition.findMany({ where: { entity: 'appointments', entityId: a.id } });
      expect(log).toMatchObject([{ from: 'confirmed', to: 'confirmed', actor: 'staff', reason: 'artist_changed:staff_edit', meta: { from_staff: roy.staff.id, to_staff: maya.staff.id } }]);
    });

    it('is refused with the reason when the new artist has an appointment then, and goes as an exception when staff say so', async () => {
      const a = await booked();
      await booked({ staffId: maya.staff.id, startTime: at(5, '15:00') });
      const res = await patch(a.id, { staffId: maya.staff.id }).expect(409);
      expect(res.body).toMatchObject({ code: 'artist_not_available', detail: 'למאיה יש כבר תור, חסימה או אירוע ביומן בשעה הזאת. אפשר להעביר בכל זאת כחריגה.' });
      expect((await reload(a.id)).staffId).toBe(roy.staff.id);

      await patch(a.id, { staffId: maya.staff.id, allowException: true }).expect(200);
      expect(await reload(a.id)).toMatchObject({ staffId: maya.staff.id, isException: true });
    });

    it("is refused outside the new artist's hours, on their time block, and on an event of their own Google Calendar", async () => {
      const a = await booked();
      await t.prisma.staff.update({ where: { id: maya.staff.id }, data: { workHours: openAllWeek('09:00', '13:00') } });
      expect((await patch(a.id, { staffId: maya.staff.id }).expect(409)).body.detail).toContain('השעה מחוץ לשעות העבודה של מאיה.');

      await t.prisma.staff.update({ where: { id: maya.staff.id }, data: { workHours: openAllWeek() } });
      const block = await t.prisma.timeBlock.create({ data: { staffId: maya.staff.id, startTime: at(5, '13:00'), endTime: at(5, '15:00'), createdById: owner.staff.id } });
      expect((await patch(a.id, { staffId: maya.staff.id }).expect(409)).body.code).toBe('artist_not_available');
      await t.prisma.timeBlock.delete({ where: { id: block.id } });

      await connect(maya, 'maya');
      t.google.personal = [{ id: 'own', status: 'confirmed', summary: 'רופא שיניים', start: { dateTime: at(5, '14:30').toISOString() }, end: { dateTime: at(5, '15:30').toISOString() } }];
      expect((await patch(a.id, { staffId: maya.staff.id }).expect(409)).body.code).toBe('artist_not_available');
      t.google.personal = [];
      await patch(a.id, { staffId: maya.staff.id }).expect(200);
    });

    it('checks the new time when the appointment moves in the same step', async () => {
      const a = await booked();
      await booked({ staffId: maya.staff.id, startTime: at(5, '14:00') });
      await patch(a.id, { staffId: maya.staff.id }).expect(409);
      await patch(a.id, { staffId: maya.staff.id, startTime: at(6, '14:00').toISOString() }).expect(200);
      expect(await reload(a.id)).toMatchObject({ staffId: maya.staff.id, startTime: at(6, '14:00') });
    });

    it('does not ask about the calendar for an appointment that took place: that is a correction of the record', async () => {
      const done = await booked({ status: 'completed', startTime: at(-3, '14:00'), finalPrice: 800 });
      await t.prisma.staff.update({ where: { id: maya.staff.id }, data: { workHours: [] } });
      await patch(done.id, { staffId: maya.staff.id }).expect(200);
    });

    it('refuses a member who left the studio, and one who does not exist', async () => {
      const a = await booked();
      await t.prisma.staff.update({ where: { id: maya.staff.id }, data: { active: false } });
      expect((await patch(a.id, { staffId: maya.staff.id }).expect(409)).body.code).toBe('staff_inactive');
      expect((await patch(a.id, { staffId: 'nobody' }).expect(404)).body.code).toBe('staff_not_found');
    });

    it("takes the event out of the previous artist's Google Calendar and makes one in the new artist's", async () => {
      await connect(roy, 'roy');
      await connect(maya, 'maya');
      const a = await booked();
      await t.http().post(`/v1/appointments/${a.id}/google-sync`).set(bearer(owner)).expect(200);
      const first = (await reload(a.id)).googleEventId!;
      expect(calendars()).toEqual(['access-roy']);

      await patch(a.id, { staffId: maya.staff.id }).expect(200);
      await t.app.get(OutboxService).drain();
      const row = await reload(a.id);
      expect(row.googleSyncStatus).toBe('synced');
      expect(row.googleEventId).not.toBe(first);
      expect(t.google.events.has(first)).toBe(false);
      expect(calendars()).toEqual(['access-maya']);
      // The bot reads both calendars and finds no studio event without an appointment behind it.
      expect(await t.prisma.outboxEvent.findMany({ where: { status: 'pending' } })).toEqual([]);
    });

    it('leaves no event behind when the new artist has no calendar connected', async () => {
      await connect(roy, 'roy');
      const a = await booked();
      await t.http().post(`/v1/appointments/${a.id}/google-sync`).set(bearer(owner)).expect(200);
      await patch(a.id, { staffId: maya.staff.id }).expect(200);
      await t.app.get(OutboxService).drain();
      expect(t.google.events.size).toBe(0);
      expect(await reload(a.id)).toMatchObject({ googleEventId: null, googleSyncStatus: 'push_failed' });
    });

    it("the customer's open request to move the appointment goes on with the new artist, and a time kept with the previous one is let go", async () => {
      const a = await booked();
      const moving = await t.prisma.bookingRequest.create({
        data: { customerId: a.customerId, kind: 'session', staffId: roy.staff.id, state: 'choosing_slot', replacesAppointmentId: a.id, quietHoldStaffId: roy.staff.id, quietHoldStart: at(7, '10:00'), quietHoldUntil: at(1, '10:00') },
      });
      await patch(a.id, { notes: 'בלי שינוי של מקעקע' }).expect(200);
      expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: moving.id } })).toMatchObject({ staffId: roy.staff.id, quietHoldStaffId: roy.staff.id });
      await patch(a.id, { staffId: maya.staff.id }).expect(200);
      expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: moving.id } })).toMatchObject({ staffId: maya.staff.id, quietHoldStaffId: null, quietHoldStart: null });
    });
  });

  describe('POST /appointments/:id/artist (BC-131)', () => {
    it('moves the appointment, and says nothing to the customer when staff turned that off', async () => {
      const a = await booked();
      await talking(a.customerId);
      const res = await move(a.id, { staffId: maya.staff.id, notifyCustomer: false }).expect(200);
      expect(res.body).toMatchObject({ appointment: { id: a.id, staffId: maya.staff.id }, projectMoved: false, customerTold: 'not_asked' });
      expect(t.whatsapp.sentText).toEqual([]);
      expect(await t.prisma.project.findUniqueOrThrow({ where: { id: a.projectId } })).toMatchObject({ primaryStaffId: roy.staff.id });
      expect(await t.prisma.stateTransition.findFirstOrThrow({ where: { entityId: a.id } })).toMatchObject({ reason: 'artist_changed:moved_to_artist' });
    });

    it('tells the customer in their language and asks whether it suits them, as a message of the bot', async () => {
      const a = await booked();
      const conversation = await talking(a.customerId);
      const res = await move(a.id, { staffId: maya.staff.id }).expect(200);
      expect(res.body.customerTold).toBe('sent');
      expect(t.whatsapp.sentText.map((m) => m.body)).toEqual([expect.stringMatching(/^היי דנה ✨\nיש שינוי בתור שלך: הוא יהיה אצל מאיה במקום אצל רועי, ביום \S+ \d+\.\d+(\.\d+)? בשעה 14:00\.\nזה בסדר מבחינתך\? אפשר לענות כאן 🖤$/u)]);
      expect(await t.prisma.message.findFirstOrThrow({ where: { conversationId: conversation.id } })).toMatchObject({ direction: 'outbound', senderType: 'ai_bot' });

      const english = await booked({}, (await makeCustomer(t, { name: 'Dana' })).id);
      await talking(english.customerId, { language: 'en' });
      await move(english.id, { staffId: maya.staff.id, startTime: at(6, '11:00').toISOString() }).expect(200);
      expect(t.whatsapp.sentText.at(-1)!.body).toMatch(/^Hi Dana ✨\nThere is a change in your appointment: it will be with מאיה instead of רועי, on \w+ \d+\.\d+(\.\d+)? at 11:00 \(new time\)\./u);
    });

    it('moves anyway and says why the customer was not told: no conversation, a closed window with a template that does not go out, a blocked customer', async () => {
      const none = await booked();
      expect((await move(none.id, { staffId: maya.staff.id }).expect(200)).body.customerTold).toBe('no_conversation');

      const closed = await booked({ startTime: at(6, '10:00') });
      await talking(closed.customerId, { whatsappWindowExpiresAt: new Date(Date.now() - 60_000) });
      t.whatsapp.failSendWith = new Error('template not approved');
      expect((await move(closed.id, { staffId: maya.staff.id }).expect(200)).body.customerTold).toBe('window_closed');
      t.whatsapp.failSendWith = null;
      expect(await notices()).toContainEqual(expect.stringMatching(/^התור של דנה השתנה, והלקוח לא קיבל על זה הודעה/u));

      const blocked = await booked({ startTime: at(7, '10:00') });
      await talking(blocked.customerId, { control: 'blocked' });
      expect((await move(blocked.id, { staffId: maya.staff.id }).expect(200)).body.customerTold).toBe('blocked');

      expect(t.whatsapp.sentText).toEqual([]);
      for (const a of [none, closed, blocked]) expect((await reload(a.id)).staffId).toBe(maya.staff.id);
    });

    it('gives the artist the project too when asked, and the next session the bot books is theirs', async () => {
      const a = await booked();
      const next = await t.prisma.bookingRequest.create({ data: { customerId: a.customerId, kind: 'session', staffId: roy.staff.id, state: 'choosing_slot', projectId: a.projectId } });
      const res = await move(a.id, { staffId: maya.staff.id, moveProject: true }).expect(200);
      expect(res.body.projectMoved).toBe(true);
      expect(await t.prisma.project.findUniqueOrThrow({ where: { id: a.projectId } })).toMatchObject({ primaryStaffId: maya.staff.id });
      expect(await t.prisma.bookingRequest.findUniqueOrThrow({ where: { id: next.id } })).toMatchObject({ staffId: maya.staff.id });
    });

    it('refuses the artist it already has, and a conflict the same way the edit does', async () => {
      const a = await booked();
      expect((await move(a.id, { staffId: roy.staff.id }).expect(409)).body.code).toBe('artist_unchanged');
      await booked({ staffId: maya.staff.id });
      expect((await move(a.id, { staffId: maya.staff.id }).expect(409)).body.code).toBe('artist_not_available');
      const res = await move(a.id, { staffId: maya.staff.id, allowException: true }).expect(200);
      expect(res.body.appointment).toMatchObject({ staffId: maya.staff.id, isException: true });
    });

    it('lets an artist hand over their own appointment, never another artist’s, and the project only when it is theirs', async () => {
      const mine = await booked();
      const hers = await booked({ staffId: maya.staff.id, startTime: at(8, '10:00') });
      await move(hers.id, { staffId: roy.staff.id }, roy).expect(403);

      const foreign = await makeProject(t, mine.customerId, { primaryStaffId: maya.staff.id });
      const inHers = await booked({ projectId: foreign.id, startTime: at(9, '10:00') }, mine.customerId);
      await move(inHers.id, { staffId: owner.staff.id, moveProject: true }, roy).expect(403);
      expect((await reload(inHers.id)).staffId).toBe(roy.staff.id);

      await move(mine.id, { staffId: maya.staff.id, moveProject: true }, roy).expect(200);
      expect(await t.prisma.project.findUniqueOrThrow({ where: { id: mine.projectId } })).toMatchObject({ primaryStaffId: maya.staff.id });
    });
  });

  describe('POST /projects/:id/artist (BC-131)', () => {
    const sleeve = async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id, { title: 'שרוול', primaryStaffId: roy.staff.id });
      const base = { projectId: project.id };
      const done = await booked({ ...base, status: 'completed', startTime: at(-10, '14:00'), finalPrice: 900 }, customer.id);
      const cancelled = await booked({ ...base, status: 'cancelled', startTime: at(3, '14:00') }, customer.id);
      const second = await booked({ ...base, startTime: at(5, '14:00') }, customer.id);
      const third = await booked({ ...base, status: 'pending', startTime: at(12, '10:00') }, customer.id);
      return { customer, project, done, cancelled, second, third };
    };

    it('moves the project with its open appointments that are still ahead, and leaves what already happened', async () => {
      const s = await sleeve();
      const res = await moveProject(s.project.id, { staffId: maya.staff.id }).expect(200);
      expect(res.body).toMatchObject({ project: { id: s.project.id, primaryStaffId: maya.staff.id }, movedAppointmentIds: [s.second.id, s.third.id], customerTold: 'no_conversation' });
      for (const a of [s.second, s.third]) expect((await reload(a.id)).staffId).toBe(maya.staff.id);
      for (const a of [s.done, s.cancelled]) expect((await reload(a.id)).staffId).toBe(roy.staff.id);
      expect(await notices()).toEqual(['הפרויקט "שרוול" של דנה עבר מרועי למאיה, יחד עם 2 התורים הפתוחים שלו.']);
      expect(await t.prisma.stateTransition.count({ where: { entity: 'appointments', reason: 'artist_changed:project_moved_to_artist' } })).toBe(2);
    });

    it('moves nothing when the new artist cannot take one of them, and says which; as exceptions when staff say so', async () => {
      const s = await sleeve();
      await booked({ staffId: maya.staff.id, startTime: at(12, '11:00') });
      const res = await moveProject(s.project.id, { staffId: maya.staff.id }).expect(409);
      expect(res.body.code).toBe('artist_not_available');
      expect(res.body.detail).toMatch(/^יום \S+, \d+\.\d+(\.\d+)? בשעה 10:00: למאיה יש כבר תור, חסימה או אירוע ביומן בשעה הזאת\. אפשר להעביר בכל זאת כחריגה\.$/u);
      expect(await t.prisma.project.findUniqueOrThrow({ where: { id: s.project.id } })).toMatchObject({ primaryStaffId: roy.staff.id });
      expect((await reload(s.second.id)).staffId).toBe(roy.staff.id);

      await moveProject(s.project.id, { staffId: maya.staff.id, allowException: true }).expect(200);
      expect(await reload(s.second.id)).toMatchObject({ staffId: maya.staff.id, isException: false });
      expect(await reload(s.third.id)).toMatchObject({ staffId: maya.staff.id, isException: true });
    });

    it('moves the Google events with the appointments', async () => {
      await connect(roy, 'roy');
      await connect(maya, 'maya');
      const s = await sleeve();
      await t.http().post(`/v1/appointments/${s.second.id}/google-sync`).set(bearer(owner)).expect(200);
      expect(calendars()).toEqual(['access-roy']);
      await moveProject(s.project.id, { staffId: maya.staff.id }).expect(200);
      await t.app.get(OutboxService).drain();
      expect(calendars()).toEqual(['access-maya']);
    });

    it('can leave the appointments where they are', async () => {
      const s = await sleeve();
      const res = await moveProject(s.project.id, { staffId: maya.staff.id, moveAppointments: false }).expect(200);
      expect(res.body.movedAppointmentIds).toEqual([]);
      expect((await reload(s.second.id)).staffId).toBe(roy.staff.id);
      expect(await notices()).toEqual(['הפרויקט "שרוול" של דנה עבר מרועי למאיה.']);
    });

    it('tells the customer once, with the nearest appointment that moved', async () => {
      const s = await sleeve();
      await talking(s.customer.id);
      const res = await moveProject(s.project.id, { staffId: maya.staff.id }).expect(200);
      expect(res.body.customerTold).toBe('sent');
      expect(t.whatsapp.sentText.map((m) => m.body)).toEqual([expect.stringMatching(/^היי דנה ✨\nיש שינוי בתור שלך: הוא יהיה אצל מאיה במקום אצל רועי, ביום \S+ \d+\.\d+(\.\d+)? בשעה 14:00\./u)]);
    });

    it('with no appointment ahead the customer hears who has their tattoo now', async () => {
      const customer = await makeCustomer(t, { name: 'דנה' });
      const project = await makeProject(t, customer.id, { title: 'שרוול', primaryStaffId: roy.staff.id });
      await talking(customer.id);
      expect((await moveProject(project.id, { staffId: maya.staff.id }).expect(200)).body.customerTold).toBe('sent');
      expect(t.whatsapp.sentText.map((m) => m.body)).toEqual(['היי דנה, עדכון קטן: מעכשיו מאיה מלווה את הקעקוע שלך. כל שאר הפרטים נשארים כמו שהם 🖤']);
    });

    it('refuses the artist it already has, a member who left, and an artist moving a project that is not theirs', async () => {
      const s = await sleeve();
      expect((await moveProject(s.project.id, { staffId: roy.staff.id }).expect(409)).body).toMatchObject({ code: 'artist_unchanged', detail: 'זה כבר המקעקע של הפרויקט.' });
      await moveProject(s.project.id, { staffId: owner.staff.id }, maya).expect(403);
      await t.prisma.staff.update({ where: { id: maya.staff.id }, data: { active: false } });
      expect((await moveProject(s.project.id, { staffId: maya.staff.id }).expect(409)).body.code).toBe('staff_inactive');
      await moveProject('nope', { staffId: owner.staff.id }).expect(404);
    });

    it('an artist hands over their own project, with the appointments that are theirs', async () => {
      const s = await sleeve();
      const covered = await booked({ projectId: s.project.id, staffId: owner.staff.id, startTime: at(20, '10:00') }, s.customer.id);
      const res = await moveProject(s.project.id, { staffId: maya.staff.id }, roy).expect(200);
      expect(res.body.movedAppointmentIds).toEqual([s.second.id, s.third.id]);
      expect(res.body.project.canManage).toBe(false);
      expect((await reload(covered.id)).staffId).toBe(owner.staff.id);
    });
  });

  describe('through a connected assistant (MCP)', () => {
    const token = async () => (await t.http().post('/v1/access-tokens').set(bearer(owner)).send({ name: 'סוכן', access: 'staff' }).expect(201)).body.token as string;
    const call = async (name: string, args: object) => {
      const res = await t
        .http()
        .post('/v1/mcp')
        .set('Accept', 'application/json, text/event-stream')
        .set('Authorization', `Bearer ${await token()}`)
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
        .expect(200);
      const result = res.body.result as { isError?: boolean; content: { text: string }[] };
      return { refused: result.isError === true, body: JSON.parse(result.content[0]!.text) };
    };

    it('update_appointment no longer books an artist who is busy; move_appointment_to_artist says what is in the way', async () => {
      const a = await booked();
      await booked({ staffId: maya.staff.id });
      expect(await call('update_appointment', { appointmentId: a.id, staffId: maya.staff.id })).toMatchObject({ refused: true, body: { code: 'artist_not_available' } });
      expect(await call('move_appointment_to_artist', { appointmentId: a.id, staffId: maya.staff.id })).toMatchObject({ refused: true, body: { code: 'artist_not_available' } });
      const moved = await call('move_appointment_to_artist', { appointmentId: a.id, staffId: maya.staff.id, startTime: at(6, '14:00').toISOString() });
      expect(moved).toMatchObject({ refused: false, body: { appointment: { staffId: maya.staff.id }, customerTold: 'no_conversation' } });
    });

    it('move_project_to_artist hands over the project and its appointments', async () => {
      const a = await booked();
      const moved = await call('move_project_to_artist', { projectId: a.projectId, staffId: maya.staff.id });
      expect(moved).toMatchObject({ refused: false, body: { project: { primaryStaffId: maya.staff.id }, movedAppointmentIds: [a.id] } });
    });
  });
});
