import { createHmac } from 'node:crypto';
import { BotTurnScheduler } from '../src/domain/conversations/turns/registry.service.js';
import { SettingsService } from '../src/domain/settings/settings.service.js';
import { EngineTurnTrigger } from '../src/flows/booking-engine/inbound/engine-trigger.service.js';
import { EDIT_UNSEEN, FLOOD_TURNS, QUOTED_MARK } from '../src/flows/booking-engine/inbound/inbound.rules.js';
import { NOT_UNDERSTOOD } from '../src/flows/booking-engine/interpret/interpretation.rules.js';
import { GUARD_FALLBACK } from '../src/flows/booking-engine/reply/guard.rules.js';
import { openAllWeek } from './helpers/dates.js';
import { makeConversation, makeCustomer, makeMessage } from './helpers/factories.js';
import { bootstrapOwner, createTestApp, resetDatabase, type SessionBody, type TestApp } from './helpers/test-app.js';

const APP_SECRET = 'app-secret-test';
const PHONE = '972501234567';
const BSUID = 'IL.13491208655302741918';
const nowS = (offsetSeconds = 0) => String(Math.floor(Date.now() / 1000) + offsetSeconds);
let seq = 0;

const envelope = (value: Record<string, unknown>, field = 'messages', phoneNumberId = 'PN_TEST') => ({
  object: 'whatsapp_business_account',
  entry: [{ id: 'WABA_TEST', changes: [{ field, value: { messaging_product: 'whatsapp', metadata: { phone_number_id: phoneNumberId }, ...value } }] }],
});
const message = (m: Record<string, unknown>, contact: Record<string, unknown> = { profile: { name: 'Jane' }, wa_id: PHONE }) =>
  envelope({ contacts: [contact], messages: [{ from: PHONE, id: `wamid.case.${++seq}`, timestamp: nowS(), ...m }] });
const text = (body: string, extra: Record<string, unknown> = {}) => message({ type: 'text', text: { body }, ...extra });

/** BC-076..BC-078: the WhatsApp cases the diagnosis of 2026-12-18 found, through the real webhook. */
describe('WhatsApp platform cases (e2e)', () => {
  let t: TestApp;
  let owner: SessionBody;

  beforeAll(async () => {
    t = await createTestApp();
  });
  beforeEach(async () => {
    await resetDatabase(t);
    t.models.reset();
    owner = await bootstrapOwner(t);
    await t.app.get(SettingsService).update({ botLevel: 'free', botScheduleMode: 'always_on' });
    await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { workHours: openAllWeek() } });
  });
  afterAll(() => t.close());

  const post = async (body: object) => {
    const raw = JSON.stringify(body);
    const signature = `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`;
    await t.http().post('/v1/webhooks/whatsapp').set('Content-Type', 'application/json').set('X-Hub-Signature-256', signature).send(raw).expect(200);
  };
  /** Fires the debounced turn now and waits until it ended (or found nothing to do). */
  const flush = async (conversationId: string) => {
    t.app.get(BotTurnScheduler).cancelAndRunNow(conversationId, () => {});
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 20));
      const c = await t.prisma.conversation.findUnique({ where: { id: conversationId } });
      if (!c?.botTurnPhase) return;
    }
  };
  const read = (r: object) => t.models.interpretations.push({ ...NOT_UNDERSTOOD, confidence: 'high', ...r });
  const conversation = () => t.prisma.conversation.findFirstOrThrow({ include: { customer: true } });

  describe('who wrote', () => {
    it('BC-076: a user known only by a username is kept and answered at the BSUID, and moves to the number once it is known', async () => {
      read({ intent: 'book', kind: 'consultation' });
      t.models.phrasings.push('בשמחה! מתי נוח לך?');
      await post(
        envelope({
          contacts: [{ profile: { name: 'Jane', username: 'jane.ink' }, user_id: BSUID }],
          messages: [{ from_user_id: BSUID, id: 'wamid.bsuid.1', timestamp: nowS(), type: 'text', text: { body: 'היי, רוצה ייעוץ' } }],
        }),
      );
      const conv = await conversation();
      expect(conv.customer).toMatchObject({ phone: BSUID, whatsappUserId: BSUID, name: 'Jane' });
      await flush(conv.id);
      expect(t.whatsapp.sentText).toEqual(['ברוך הבא לINKMIND קעקועים', 'בשמחה! מתי נוח לך?'].map((body) => ({ to: BSUID, body })));

      await post(message({ type: 'text', text: { body: 'זה המספר שלי' }, from_user_id: BSUID }, { profile: { name: 'Jane' }, wa_id: PHONE, user_id: BSUID }));
      expect(await t.prisma.customer.count()).toBe(1);
      expect((await conversation()).customer).toMatchObject({ phone: `+${PHONE}`, whatsappUserId: BSUID });
    });

    it('BC-076: a number change keeps the same customer; a number that belongs to another customer goes to staff to merge', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}`, name: 'Jane' });
      await makeConversation(t, customer.id);
      const change = (from: string, to: string) =>
        message({ from, type: 'system', system: { body: 'changed', type: 'user_changed_number', wa_id: to } });
      await post(change(PHONE, '972509999999'));
      expect(await t.prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).toMatchObject({ phone: '+972509999999' });
      expect(await t.prisma.notification.findFirst({ where: { title: 'לקוח החליף מספר וואטסאפ' } })).not.toBeNull();

      const other = await makeCustomer(t, { phone: '+972508888888', name: 'Dana' });
      await post(change('972509999999', '972508888888'));
      expect(await t.prisma.customer.findUniqueOrThrow({ where: { id: customer.id } })).toMatchObject({ phone: '+972509999999' });
      expect(await t.prisma.customer.findUniqueOrThrow({ where: { id: other.id } })).toMatchObject({ phone: '+972508888888' });
      expect((await t.prisma.notification.findMany({ where: { type: 'warning' } })).map((n) => n.message).join()).toContain('לאחד');
    });

    it('BC-078: an event for another business number is not ours and is skipped', async () => {
      await post(envelope({ contacts: [{ wa_id: PHONE }], messages: [{ from: PHONE, id: 'wamid.other', timestamp: nowS(), type: 'text', text: { body: 'היי' } }] }, 'messages', 'PN_SOMEONE_ELSE'));
      expect(await t.prisma.message.count()).toBe(0);
    });

    it('BC-078: a batch over Express’s old 100 KB limit is accepted', async () => {
      await post(text('א'.repeat(150_000)));
      expect(await t.prisma.message.count()).toBe(1);
    });
  });

  describe('what was written', () => {
    it('B-94, BC-198: a customer’s reaction shows on the message it points at, tells nobody and starts no turn', async () => {
      await post(text('היי'));
      const conv = await conversation();
      const ours = await makeMessage(t, conv.id, { direction: 'outbound', senderType: 'staff', body: 'מתאים?' });
      await t.prisma.notification.deleteMany();
      const reaction = (emoji: string, target = ours.whatsappMessageId) => post(message({ type: 'reaction', reaction: { message_id: target, emoji } }));
      const shown = async () => (await t.prisma.message.findUniqueOrThrow({ where: { id: ours.id } })).customerReaction;
      await reaction('👍');
      expect(await shown()).toBe('👍');
      await reaction('❤️');
      expect(await shown()).toBe('❤️');
      await reaction('');
      expect(await shown()).toBeNull();
      await reaction('👍', 'wamid.never-stored');
      expect(await t.prisma.message.count()).toBe(2);
      expect(await t.prisma.notification.count()).toBe(0);
      expect(await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } })).toMatchObject({ lastMessagePreview: 'היי', lastMessageAt: conv.lastMessageAt });
    });

    it('BC-077: an edit is never read to the model as the customer’s words: the bot asks for the new text', async () => {
      await post(message({ type: 'unsupported', unsupported: { type: 'edit' }, errors: [{ code: 131051, title: 'Message type unknown' }] }));
      const conv = await conversation();
      await flush(conv.id);
      expect(t.models.interpreterPrompts).toEqual([]);
      expect(t.whatsapp.sentText.map((m) => m.body)).toEqual([EDIT_UNSEEN]);
      expect(await t.prisma.message.findFirstOrThrow({ where: { direction: 'inbound' } })).toMatchObject({ type: 'text', platformKind: 'edit' });
    });

    it('BC-078: a reply that quotes an older message is read against it', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}` });
      const conv = await makeConversation(t, customer.id, { control: 'bot', whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000) });
      const at = (s: number) => new Date(Date.now() - s * 1000);
      await t.prisma.message.createMany({
        data: [
          { conversationId: conv.id, whatsappMessageId: 'wamid.q1', direction: 'outbound', senderType: 'ai_bot', type: 'text', body: 'יש לך כבר קעקועים?', timestamp: at(60), createdAt: at(60) },
          { conversationId: conv.id, whatsappMessageId: 'wamid.q2', direction: 'outbound', senderType: 'ai_bot', type: 'text', body: 'ובאיזה גודל?', timestamp: at(50), createdAt: at(50) },
        ],
      });
      read({ intent: 'other' });
      await post(message({ type: 'text', text: { body: 'כן, שניים' }, context: { from: '972000', id: 'wamid.q1' } }));
      await flush(conv.id);
      expect(t.models.interpreterPrompts[0]).toContain(`${QUOTED_MARK} יש לך כבר קעקועים?`);
    });

    it('BC-077: a forwarded message is marked as someone else’s words', async () => {
      read({ intent: 'other' });
      await post(text('הקעקוע הזה מהמם', { context: { forwarded: true } }));
      const conv = await conversation();
      expect(await t.prisma.message.findFirstOrThrow()).toMatchObject({ forwarded: true });
      await flush(conv.id);
      expect(t.models.interpreterPrompts[0]).toContain('[הודעה מועברת] הקעקוע הזה מהמם');
    });
  });

  describe('when the bot cannot answer', () => {
    it('BC-078: a message whose 24-hour window closed before the bot got to it goes to staff, nothing is sent', async () => {
      await post(text('היי', { timestamp: nowS(-25 * 3600) }));
      const conv = await conversation();
      await flush(conv.id);
      expect(t.whatsapp.sentText).toEqual([]);
      expect(t.models.interpreterPrompts).toEqual([]);
      const after = await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } });
      expect(after.control).toBe('staff');
      expect(JSON.stringify(after.staffCallContext)).toContain('24');
    });

    it('BC-078: when the bot’s hours return after the window closes, staff are told at once', async () => {
      // The bot works only three days from now: by then the window is long closed.
      const day = (new Date().getDay() + 3) % 7;
      await t.app.get(SettingsService).update({ botScheduleMode: 'custom_hours', botActiveHours: [{ day, start: '09:00', end: '10:00' }] });
      await post(text('היי'));
      const conv = await conversation();
      await flush(conv.id);
      expect(t.whatsapp.sentText).toEqual([]);
      const after = await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } });
      expect(after.control).toBe('staff');
      expect(JSON.stringify(after.staffCallContext)).toContain('מחוץ לשעות הבוט');
    });

    it('BC-078: a conversation with more turns in an hour than a person writes goes to staff before another model call', async () => {
      await post(text('היי'));
      const conv = await conversation();
      const m = await t.prisma.message.findFirstOrThrow();
      await t.prisma.botTurn.createMany({ data: Array.from({ length: FLOOD_TURNS }, () => ({ conversationId: conv.id, messageId: m.id, decision: { do: 'reply' }, outcome: 'sent' as const })) });
      await post(text('עוד הודעה'));
      await flush(conv.id);
      expect(t.models.interpreterPrompts).toEqual([]);
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } })).control).toBe('staff');
    });

    it('BC-078: a turn a restart cut before its reply: the customer gets the fallback and staff take over', async () => {
      await post(text('היי'));
      const conv = await conversation();
      t.app.get(BotTurnScheduler).cancel(conv.id);
      const m = await t.prisma.message.findFirstOrThrow();
      await t.prisma.botTurn.create({ data: { conversationId: conv.id, messageId: m.id, decision: { do: 'reply' }, createdAt: new Date(Date.now() - 5 * 60_000) } });
      await t.app.get(EngineTurnTrigger).sweep();
      expect(t.whatsapp.sentText.map((s) => s.body)).toEqual([GUARD_FALLBACK]);
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } })).control).toBe('staff');
      expect(await t.prisma.botTurn.findFirstOrThrow()).toMatchObject({ outcome: 'handed_off' });
    });
  });

  describe('what Meta tells us later', () => {
    const failed = (wamid: string) =>
      envelope({ statuses: [{ id: wamid, status: 'failed', timestamp: nowS(), recipient_id: PHONE, errors: [{ code: 131026, title: 'Message undeliverable' }] }] });

    it('BC-078: the bot’s reply failed after it was sent: staff are told why and take the conversation, once', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}`, name: 'Jane' });
      const conv = await makeConversation(t, customer.id, { control: 'bot' });
      await t.prisma.message.create({
        data: { conversationId: conv.id, whatsappMessageId: 'wamid.OUT', direction: 'outbound', senderType: 'ai_bot', type: 'text', body: 'x', status: 'sent', timestamp: new Date() },
      });
      await post(failed('wamid.OUT'));
      await post(failed('wamid.OUT'));
      const after = await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } });
      expect(after.control).toBe('staff');
      expect(JSON.stringify(after.staffCallContext)).toContain('לא נמסרה');
      expect(await t.prisma.notification.count({ where: { title: 'שיחה צריכה צוות' } })).toBe(1);
    });

    it('BC-078: a staff message that failed is reported to staff with its reason', async () => {
      const customer = await makeCustomer(t, { phone: `+${PHONE}`, name: 'Jane' });
      const conv = await makeConversation(t, customer.id, { control: 'staff' });
      await t.prisma.message.create({
        data: { conversationId: conv.id, whatsappMessageId: 'wamid.STAFF', direction: 'outbound', senderType: 'staff', type: 'text', body: 'x', status: 'sent', timestamp: new Date() },
      });
      await post(failed('wamid.STAFF'));
      expect((await t.prisma.notification.findFirstOrThrow({ where: { title: 'הודעה ללקוח לא נמסרה' } })).message).toContain('אין לו וואטסאפ');
    });

    it('BC-078: a message the studio sent from the WhatsApp Business app is kept as staff’s and the bot stands down', async () => {
      await post(text('היי'));
      const conv = await conversation();
      t.app.get(BotTurnScheduler).cancel(conv.id);
      await post(envelope({ message_echoes: [{ from: '972000000000', to: PHONE, id: 'wamid.echo', timestamp: nowS(), type: 'text', text: { body: 'היי, כאן דנה מהסטודיו' } }] }, 'smb_message_echoes'));
      expect(await t.prisma.message.findFirstOrThrow({ where: { whatsappMessageId: 'wamid.echo' } })).toMatchObject({ direction: 'outbound', senderType: 'staff', body: 'היי, כאן דנה מהסטודיו' });
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } })).control).toBe('staff');
    });

    it('BC-198: a reaction the studio gave from the WhatsApp Business app shows on the message, and the bot goes on', async () => {
      await post(text('היי'));
      const conv = await conversation();
      const theirs = await t.prisma.message.findFirstOrThrow({ where: { conversationId: conv.id } });
      await post(envelope({ message_echoes: [{ from: '972000000000', to: PHONE, id: 'wamid.echo.r', timestamp: nowS(), type: 'reaction', reaction: { message_id: theirs.whatsappMessageId, emoji: '🙏' } }] }, 'smb_message_echoes'));
      expect(await t.prisma.message.findMany()).toMatchObject([{ id: theirs.id, studioReaction: '🙏' }]);
      expect((await t.prisma.conversation.findUniqueOrThrow({ where: { id: conv.id } })).control).toBe('bot');
    });

    it('BC-078: a paused template is logged and staff are told; an approved one is only logged', async () => {
      const update = (event: string) =>
        envelope({ event, message_template_id: 1, message_template_name: 'appointment_reminder_1d', message_template_language: 'he', reason: 'NONE' }, 'message_template_status_update');
      await post(update('APPROVED'));
      expect(await t.prisma.notification.count()).toBe(0);
      await post(update('PAUSED'));
      expect((await t.prisma.notification.findFirstOrThrow()).message).toContain('appointment_reminder_1d');
      expect(await t.prisma.whatsappErrorLog.count({ where: { message: { contains: 'message_template_status_update' } } })).toBe(2);
    });
  });
});
