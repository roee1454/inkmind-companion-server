import { createHmac } from 'node:crypto';
import { addArtist, customer, engineStudio } from './helpers/acceptance.js';
import { makeAppointment, makeConversation, makeCustomer, makeMessage } from './helpers/factories.js';
import { addMember, bearer, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const APP_SECRET = 'app-secret-test';
let seq = 0;

/**
 * BC-102: the studio's blacklist. A customer on it is still answered and booked; staff see the mark wherever the
 * customer shows, the bot tells staff when one returns, and the bot marks a customer who was abusive.
 */
describe('Customer blacklist (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await engineStudio(t);
  });
  afterAll(() => t.close());

  const mark = (id: string, body: object, as = owner) => t.http().put(`/v1/customers/${id}/blacklist`).set(bearer(as)).send(body);
  const unmark = (id: string, as = owner) => t.http().delete(`/v1/customers/${id}/blacklist`).set(bearer(as));
  const list = (query = '', as = owner) => t.http().get(`/v1/customers${query}`).set(bearer(as));
  const history = (customerId: string) =>
    t.prisma.stateTransition.findMany({ where: { entity: 'customers', entityId: customerId }, orderBy: { createdAt: 'asc' }, select: { from: true, to: true, event: true, actor: true, reason: true } });
  const notices = (title: string) => t.prisma.notification.findMany({ where: { title }, orderBy: { createdAt: 'asc' } });

  describe('staff', () => {
    it('put a customer on the list with a reason and a note; the customer says who, when and why', async () => {
      const c = await makeCustomer(t, { name: 'דנה' });
      const res = await mark(c.id, { reason: 'no_show', note: '  לא הגיעה לסשן ולא ענתה לטלפון ' }).expect(200);
      expect(res.body.blacklist).toMatchObject({ reason: 'no_show', note: 'לא הגיעה לסשן ולא ענתה לטלפון', by: 'staff', staffId: owner.staff.id, staffName: 'רואי' });
      expect(Date.now() - new Date(res.body.blacklist.since).getTime()).toBeLessThan(5_000);

      const again = await t.http().get(`/v1/customers/${c.id}`).set(bearer(owner)).expect(200);
      expect(again.body.blacklist).toEqual(res.body.blacklist);
      expect(await history(c.id)).toEqual([{ from: 'clear', to: 'blacklisted', event: 'blacklisted', actor: `staff:${owner.staff.id}`, reason: 'no_show' }]);
    });

    it('a customer who is not on the list has no mark', async () => {
      const c = await makeCustomer(t);
      expect((await t.http().get(`/v1/customers/${c.id}`).set(bearer(owner)).expect(200)).body.blacklist).toBeNull();
    });

    it('"another reason" needs a note; a named reason does not', async () => {
      const c = await makeCustomer(t);
      for (const body of [{ reason: 'other' }, { reason: 'other', note: '   ' }, { reason: 'other', note: null }]) {
        const res = await mark(c.id, body).expect(400);
        expect(res.body.code).toBe('blacklist_note_required');
      }
      expect((await mark(c.id, { reason: 'other', note: 'ביטל שלוש פעמים ברגע האחרון' }).expect(200)).body.blacklist).toMatchObject({ reason: 'other', note: 'ביטל שלוש פעמים ברגע האחרון' });
      expect((await mark(c.id, { reason: 'unpleasant' }).expect(200)).body.blacklist).toMatchObject({ reason: 'unpleasant', note: null });
    });

    it('refuses a reason it does not know and a customer that does not exist', async () => {
      const c = await makeCustomer(t);
      await mark(c.id, { reason: 'rude' }).expect(400);
      await mark(c.id, {}).expect(400);
      expect((await mark('nobody', { reason: 'no_show' }).expect(404)).body.code).toBe('customer_not_found');
      expect((await unmark('nobody').expect(404)).body.code).toBe('customer_not_found');
    });

    it('changing the reason keeps who marked the customer and when', async () => {
      const artist = await addMember(t, owner, { name: 'מאיה', email: 'maya@studio.test' });
      const c = await makeCustomer(t);
      const first = (await mark(c.id, { reason: 'no_show' }).expect(200)).body.blacklist;
      await makeConversation(t, c.id, { assignedStaffId: artist.staff.id });
      const changed = (await mark(c.id, { reason: 'abusive', note: 'קילל בטלפון' }, artist).expect(200)).body.blacklist;
      expect(changed).toMatchObject({ reason: 'abusive', note: 'קילל בטלפון', since: first.since, staffId: owner.staff.id });
      expect((await history(c.id)).map((h) => h.event)).toEqual(['blacklisted', 'blacklist_changed']);
    });

    it('take a customer off the list; one who was not on it stays as they are', async () => {
      const c = await makeCustomer(t);
      await mark(c.id, { reason: 'unpleasant', note: 'צעק על הצוות' }).expect(200);
      expect((await unmark(c.id).expect(200)).body.blacklist).toBeNull();
      expect(await t.prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).toMatchObject({
        blacklistedAt: null,
        blacklistReason: null,
        blacklistNote: null,
        blacklistSource: null,
        blacklistedByStaffId: null,
      });
      expect((await unmark(c.id).expect(200)).body.blacklist).toBeNull();
      expect((await history(c.id)).map((h) => `${h.from}>${h.to}`)).toEqual(['clear>blacklisted', 'blacklisted>clear']);
    });

    it('an artist marks only a customer they may see', async () => {
      const artist = await addMember(t, owner, { name: 'מאיה', email: 'maya@studio.test' });
      const theirs = await makeCustomer(t);
      await makeAppointment(t, theirs.id, { staffId: artist.staff.id });
      const other = await makeCustomer(t);
      expect((await mark(theirs.id, { reason: 'no_show' }, artist).expect(200)).body.blacklist).toMatchObject({ staffId: artist.staff.id, staffName: 'מאיה' });
      await mark(other.id, { reason: 'no_show' }, artist).expect(404);
      await mark(other.id, { reason: 'no_show' }).expect(200);
      await unmark(other.id, artist).expect(404);
      expect((await t.prisma.customer.findUniqueOrThrow({ where: { id: other.id } })).blacklistedAt).not.toBeNull();
    });

    it('a removed staff member leaves the mark, without a name', async () => {
      const artist = await addMember(t, owner, { name: 'מאיה', email: 'maya@studio.test' });
      const c = await makeCustomer(t);
      await makeConversation(t, c.id, { assignedStaffId: artist.staff.id });
      await mark(c.id, { reason: 'no_show' }, artist).expect(200);
      await t.prisma.staff.delete({ where: { id: artist.staff.id } });
      expect((await t.http().get(`/v1/customers/${c.id}`).set(bearer(owner)).expect(200)).body.blacklist).toMatchObject({ reason: 'no_show', by: 'staff', staffId: null, staffName: null });
    });
  });

  describe('the list', () => {
    it('`blacklisted=true` gives the list, the last customer marked first; `false` gives everyone else', async () => {
      const [a, b, c] = await Promise.all(['אבי', 'בני', 'גלי'].map((name) => makeCustomer(t, { name })));
      await mark(a!.id, { reason: 'no_show' }).expect(200);
      await mark(c!.id, { reason: 'abusive' }).expect(200);
      // A later edit of the first one does not move it up: the list is by when each was marked.
      await t.http().patch(`/v1/customers/${a!.id}`).set(bearer(owner)).send({ email: 'a@x.test' }).expect(200);

      const listed = (await list('?blacklisted=true').expect(200)).body;
      expect(listed.items.map((x: { name: string }) => x.name)).toEqual(['גלי', 'אבי']);
      expect(listed.nextCursor).toBeNull();
      expect(listed.items[0].blacklist.reason).toBe('abusive');
      expect((await list('?blacklisted=false').expect(200)).body.items.map((x: { id: string }) => x.id)).toEqual([b!.id]);
      expect((await list().expect(200)).body.items).toHaveLength(3);
      expect((await list('?blacklisted=true&q=אבי').expect(200)).body.items.map((x: { name: string }) => x.name)).toEqual(['אבי']);
      await list('?blacklisted=yes').expect(400);
    });

    it('pages through a long list', async () => {
      for (let i = 0; i < 3; i++) await mark((await makeCustomer(t, { name: `לקוח ${i}` })).id, { reason: 'no_show' }).expect(200);
      const first = (await list('?blacklisted=true&limit=2').expect(200)).body;
      expect(first.items).toHaveLength(2);
      const rest = (await list(`?blacklisted=true&limit=2&cursor=${first.nextCursor}`).expect(200)).body;
      expect(rest.items).toHaveLength(1);
      expect(rest.nextCursor).toBeNull();
    });

    it('an artist sees only their own customers on it', async () => {
      const artist = await addMember(t, owner, { name: 'מאיה', email: 'maya@studio.test' });
      const theirs = await makeCustomer(t, { name: 'שלה' });
      await makeConversation(t, theirs.id, { assignedStaffId: artist.staff.id });
      const other = await makeCustomer(t, { name: 'אחר' });
      await mark(theirs.id, { reason: 'no_show' }).expect(200);
      await mark(other.id, { reason: 'no_show' }).expect(200);
      expect((await list('?blacklisted=true', artist).expect(200)).body.items.map((x: { name: string }) => x.name)).toEqual(['שלה']);
    });
  });

  describe('where staff decide', () => {
    it("the conversation's inbox row says the customer is on the list", async () => {
      const marked = await makeCustomer(t, { name: 'דנה' });
      const clean = await makeCustomer(t, { name: 'רון' });
      await makeConversation(t, marked.id);
      await makeConversation(t, clean.id);
      await mark(marked.id, { reason: 'abusive' }).expect(200);
      const rows = (await t.http().get('/v1/conversations').set(bearer(owner)).expect(200)).body as { customerName: string; customerBlacklisted: boolean }[];
      expect(Object.fromEntries(rows.map((r) => [r.customerName, r.customerBlacklisted]))).toEqual({ דנה: true, רון: false });
    });

    it('a decision card carries the mark, and so does the notice that opens it', async () => {
      await addArtist(t, 'מאיה לוי');
      const c = await customer(t, 'רוני');
      await mark(c.customer.id, { reason: 'no_show', note: 'הבריז פעמיים' }).expect(200);
      await c.says('רוצה קעקוע', { intent: 'book', kind: 'session' }, { phrased: 'מה הקעקוע?' });
      await c.says('מאיה. גל קטן על הקרסול, בערך 5 ס"מ שחור', { intent: 'choose_artist', artist: 'מאיה', description: 'גל קטן שחור', placement: 'קרסול', size: 5 });
      expect((await c.request())!.state).toBe('awaiting_estimate');

      const { body } = await t.http().get('/v1/bot-cards').set(bearer(owner)).expect(200);
      expect(body.cards).toMatchObject([{ kind: 'estimate', customerName: 'רוני', customerBlacklist: { reason: 'no_show', note: 'הבריז פעמיים' } }]);
      const [notice] = await notices('בקשה להערכת מחיר');
      expect(notice).toMatchObject({ type: 'warning' });
      expect(notice!.message).toBe('לקוח שלח פרטים לקעקוע ומחכה להערכה. שימו לב: לקוח מושחר (הברזה מתור: הבריז פעמיים).');
    });

    it('a card and a notice of a customer who is not on the list are as before', async () => {
      await addArtist(t, 'מאיה לוי');
      const c = await customer(t, 'רוני');
      await c.says('רוצה קעקוע', { intent: 'book', kind: 'session' }, { phrased: 'מה הקעקוע?' });
      await c.says('מאיה. גל קטן על הקרסול, בערך 5 ס"מ שחור', { intent: 'choose_artist', artist: 'מאיה', description: 'גל קטן שחור', placement: 'קרסול', size: 5 });
      const { body } = await t.http().get('/v1/bot-cards').set(bearer(owner)).expect(200);
      expect(body.cards[0].customerBlacklist).toBeNull();
      expect((await notices('בקשה להערכת מחיר'))[0]).toMatchObject({ type: 'info', message: 'לקוח שלח פרטים לקעקוע ומחכה להערכה.' });
    });
  });

  describe('the bot', () => {
    it('serves a customer on the list like any other, and the model is never told about the mark', async () => {
      const c = await customer(t, 'דנה');
      await mark(c.customer.id, { reason: 'abusive', note: 'קיללה את הצוות' }).expect(200);
      const { reply, outcome } = await c.says('היי, רוצה ייעוץ', { intent: 'book', kind: 'consultation' }, { phrased: 'בשמחה! מתי נוח לך?' });
      expect(outcome).toMatchObject({ ran: true, delivery: 'send' });
      expect(reply).toBe('בשמחה! מתי נוח לך?');
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: c.conversation.id } })).control).toBe('bot');
      for (const prompt of [...t.models.interpreterPrompts, ...t.models.phraserPrompts]) {
        expect(prompt).not.toContain('מושחר');
        expect(prompt).not.toContain('קיללה את הצוות');
      }
    });

    it('puts a customer who wrote something abusive on the list, with their words, and tells staff', async () => {
      const c = await customer(t, 'דנה');
      await c.says('לך תזדיין יא אפס', { intent: 'offensive' });
      const row = await t.prisma.customer.findUniqueOrThrow({ where: { id: c.customer.id } });
      expect(row).toMatchObject({ blacklistReason: 'abusive', blacklistSource: 'bot', blacklistedByStaffId: null, blacklistNote: 'הבוט סימן אחרי ההודעה: "לך תזדיין יא אפס"' });
      expect(row.blacklistedAt).not.toBeNull();
      // The conversation goes to a person, as an abusive message did before.
      const rows = (await t.http().get('/v1/conversations').set(bearer(owner)).expect(200)).body;
      expect(rows).toMatchObject([{ control: 'staff', staffCallDetails: 'הלקוח כתב הודעה פוגענית או לא ראויה.', customerBlacklisted: true }]);

      const [notice] = await notices('הבוט הוסיף לקוח לרשימת המושחרים');
      expect(notice).toMatchObject({ type: 'warning', link: `/customers/${c.customer.id}` });
      expect(notice!.message).toContain('דנה');
      expect(await history(c.customer.id)).toEqual([{ from: 'clear', to: 'blacklisted', event: 'blacklisted', actor: 'bot', reason: 'abusive' }]);

      const dto = (await t.http().get(`/v1/customers/${c.customer.id}`).set(bearer(owner)).expect(200)).body;
      expect(dto.blacklist).toMatchObject({ reason: 'abusive', by: 'bot', staffId: null, staffName: null });
      // A wrong mark is taken off like any other.
      expect((await unmark(c.customer.id).expect(200)).body.blacklist).toBeNull();
    });

    it("leaves a mark staff made as it is when the customer is abusive again", async () => {
      const c = await customer(t, 'דנה');
      await mark(c.customer.id, { reason: 'no_show', note: 'לא הגיעה' }).expect(200);
      await c.says('חבורת גנבים', { intent: 'offensive' });
      expect(await t.prisma.customer.findUniqueOrThrow({ where: { id: c.customer.id } })).toMatchObject({ blacklistReason: 'no_show', blacklistNote: 'לא הגיעה', blacklistSource: 'staff' });
      expect(await notices('הבוט הוסיף לקוח לרשימת המושחרים')).toHaveLength(0);
    });

    it('does not mark a customer for a complaint or for asking for a person', async () => {
      const c = await customer(t, 'דנה');
      await c.says('הקעקוע יצא עקום ואני רוצה החזר', { intent: 'complaint' }, { phrased: 'מצטער לשמוע.' });
      const d = await customer(t, 'רון');
      await d.says('תנו לי לדבר עם בן אדם', { intent: 'wants_human' });
      expect(await t.prisma.customer.count({ where: { blacklistedAt: { not: null } } })).toBe(0);
    });
  });

  describe('a customer on the list writes', () => {
    const PHONE = '972501234567';
    const post = async (body: string, at = new Date()) => {
      const raw = JSON.stringify({
        object: 'whatsapp_business_account',
        entry: [
          {
            changes: [
              {
                field: 'messages',
                value: {
                  contacts: [{ profile: { name: 'Jane' }, wa_id: PHONE }],
                  messages: [{ from: PHONE, id: `wamid.blacklist.${++seq}`, timestamp: String(Math.floor(at.getTime() / 1000)), type: 'text', text: { body } }],
                },
              },
            ],
          },
        ],
      });
      const signature = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
      await t.http().post('/v1/webhooks/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', signature).send(raw).expect(200);
    };
    const RETURNED = 'לקוח מושחר כתב לסטודיו';

    it('staff are told once when they come back after a day of silence, not on every message', async () => {
      const c = await makeCustomer(t, { phone: `+${PHONE}`, name: 'דנה' });
      const conv = await makeConversation(t, c.id, { control: 'staff' });
      await makeMessage(t, conv.id, { timestamp: new Date(Date.now() - 3 * 24 * 3_600_000) });
      await mark(c.id, { reason: 'no_show', note: 'הבריזה פעמיים' }).expect(200);

      await post('היי, אפשר לקבוע?');
      const [notice] = await notices(RETURNED);
      expect(notice).toMatchObject({ type: 'warning', link: `/conversations/${conv.id}`, message: 'הודעה חדשה מאת דנה. לקוח מושחר (הברזה מתור: הבריזה פעמיים).' });
      await post('אני פנויה ביום שלישי');
      expect(await notices(RETURNED)).toHaveLength(1);
    });

    it('a customer marked by phone before they ever wrote is announced on their first message', async () => {
      const c = (await t.http().post('/v1/customers').set(bearer(owner)).send({ phone: `+${PHONE}`, name: 'רון' }).expect(201)).body;
      await mark(c.id, { reason: 'unpleasant' }).expect(200);
      await post('שלום');
      expect(await notices(RETURNED)).toMatchObject([{ message: 'הודעה חדשה מאת רון. לקוח מושחר (התנהגות לא נעימה).' }]);
    });

    it('nobody is told about a customer who is not on the list, or one who is blocked', async () => {
      await post('שלום');
      expect(await notices(RETURNED)).toHaveLength(0);

      const c = await t.prisma.customer.findFirstOrThrow();
      const conv = await t.prisma.conversation.findFirstOrThrow();
      await t.prisma.message.deleteMany();
      await mark(c.id, { reason: 'abusive' }).expect(200);
      await t.prisma.conversation.update({ where: { id: conv.id }, data: { control: 'blocked' } });
      await post('עוד הודעה');
      expect(await notices(RETURNED)).toHaveLength(0);
    });
  });

  describe('an assistant connected as staff (MCP)', () => {
    const token = async () => (await t.http().post('/v1/access-tokens').set(bearer(owner)).send({ name: 'סוכן', access: 'staff' }).expect(201)).body.token as string;
    const call = async (bearerToken: string, name: string, args: object = {}) => {
      const res = await t
        .http()
        .post('/v1/mcp')
        .set('Accept', 'application/json, text/event-stream')
        .set('Authorization', `Bearer ${bearerToken}`)
        .send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
        .expect(200);
      const result = res.body.result as { isError?: boolean; content: { text: string }[] };
      const text = result.content[0]!.text;
      // A tool the access does not have answers in the protocol's own words, not JSON.
      return { isError: result.isError === true, value: text.startsWith('{') ? JSON.parse(text) : text };
    };

    it('reads the list, puts a customer on it and takes them off', async () => {
      const staff = await token();
      const c = await makeCustomer(t, { name: 'דנה' });
      const marked = await call(staff, 'blacklist_customer', { customerId: c.id, reason: 'no_show', note: 'לא הגיעה' });
      expect(marked.value.blacklist).toMatchObject({ reason: 'no_show', note: 'לא הגיעה', by: 'staff', staffId: owner.staff.id });

      const listed = await call(staff, 'list_customers', { blacklisted: 'true' });
      expect(listed.value.items.map((x: { id: string }) => x.id)).toEqual([c.id]);
      expect((await call(staff, 'get_customer', { id: c.id })).value.blacklist.reason).toBe('no_show');

      const refused = await call(staff, 'blacklist_customer', { customerId: c.id, reason: 'other' });
      expect(refused).toMatchObject({ isError: true, value: { code: 'blacklist_note_required' } });

      expect((await call(staff, 'remove_customer_from_blacklist', { customerId: c.id })).value.blacklist).toBeNull();
      expect((await call(staff, 'list_customers', { blacklisted: 'true' })).value.items).toEqual([]);
    });

    it('an assistant that only looks reads the list and cannot change it', async () => {
      const read = (await t.http().post('/v1/access-tokens').set(bearer(owner)).send({ name: 'קורא' }).expect(201)).body.token as string;
      const c = await makeCustomer(t, { name: 'דנה' });
      await mark(c.id, { reason: 'abusive' }).expect(200);
      expect((await call(read, 'list_customers', { blacklisted: 'true' })).value.items).toHaveLength(1);
      expect((await call(read, 'remove_customer_from_blacklist', { customerId: c.id })).isError).toBe(true);
      expect((await t.prisma.customer.findUniqueOrThrow({ where: { id: c.id } })).blacklistedAt).not.toBeNull();
    });
  });
});
