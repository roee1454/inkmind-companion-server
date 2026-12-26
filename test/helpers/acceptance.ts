import { SettingsService } from '../../src/domain/settings/settings.service.js';
import { EngineTurnRunner } from '../../src/flows/booking-engine/inbound/runner.service.js';
import { NOT_UNDERSTOOD, type Interpretation } from '../../src/flows/booking-engine/interpret/interpretation.rules.js';
import { openAllWeek } from './dates.js';
import { makeConversation, makeCustomer, makeMessage } from './factories.js';
import { bootstrapOwner, type SessionBody, type TestApp } from './test-app.js';

// docs/bot-spec/07-acceptance.md: every scenario runs the whole customer turn (runner, turn, reply)
// against the real database, with the interpreter and the phraser scripted.

export type Reading = Partial<Interpretation>;

/** A studio on the new engine at level free, with the owner as its one artist, working every day 09:00-20:00. */
export async function engineStudio(t: TestApp, settings: Record<string, unknown> = {}): Promise<SessionBody> {
  const owner = await bootstrapOwner(t);
  await t.prisma.staff.update({ where: { id: owner.staff.id }, data: { name: 'רואי', workHours: openAllWeek() } });
  // The studio default is 09:00-21:00 (BC-058); scenarios run at any hour, so the bot answers around the clock unless one sets hours.
  await t.app.get(SettingsService).update({ studioName: 'Inkmind', botLevel: 'free', botScheduleMode: 'always_on', ...settings });
  return owner;
}

/** Another active artist, working every day 09:00-20:00 unless told otherwise. */
export const addArtist = (t: TestApp, name: string, data: Record<string, unknown> = {}) =>
  t.prisma.staff.create({ data: { email: `${name}.${Date.now()}@studio.test`, role: 'staff', name, workHours: openAllWeek(), ...data } });

/** What opens the first reply of every conversation (BC-185). */
export const WELCOME = /^(?:ברוך הבא|ברוכה הבאה) לINKMIND קעקועים\n\n|^Welcome to INKMIND Tattoos\n\n/u;

export interface Said {
  /** What the customer got: the sent text at level free, the draft at supervised, null when the bot stayed silent. The welcome of a first reply (BC-185) is left out. */
  reply: string | null;
  outcome: Awaited<ReturnType<EngineTurnRunner['run']>>;
}

/** A customer with a conversation, and `says` to talk to the bot. */
export async function customer(t: TestApp, name = 'דנה') {
  const row = await makeCustomer(t, { name });
  const conversation = await makeConversation(t, row.id);
  const request = () => t.prisma.bookingRequest.findFirst({ where: { customerId: row.id }, orderBy: { createdAt: 'desc' } });
  /**
   * The customer writes `text`. `reads` is what the interpreter answers (null when a bare answer is read
   * without the model); `phrased` is what the phraser writes, when the reply has a phrased part; `file`
   * sends a photo or a document, with `text` as its caption.
   */
  const says = async (
    text: string,
    reads: Reading | null = null,
    opts: { phrased?: string; translated?: string; at?: Date; file?: 'image' | 'document'; keepArtistStep?: boolean } = {},
  ): Promise<Said> => {
    await makeMessage(t, conversation.id, {
      body: text || null,
      timestamp: opts.at ?? new Date(),
      ...(opts.file ? { type: opts.file, mediaKey: `messages/${opts.file}-${Date.now()}` } : {}),
    });
    if (reads) t.models.interpretations.push({ ...NOT_UNDERSTOOD, confidence: 'high', ...reads });
    if (opts.phrased) t.models.phrasings.push(opts.phrased);
    if (opts.translated) t.models.translations.push(opts.translated);
    const outcome = await t.app.get(EngineTurnRunner).run(conversation.id, opts.at);
    // Nothing left over for the next turn: each turn scripts its own model answers.
    t.models.interpretations = [];
    t.models.phrasings = [];
    t.models.translations = [];
    // R12: with the studio's one artist the bot asks whether his work suits; a scenario about something else
    // answers yes and goes on, unless it keeps that step to look at it.
    if (reads?.kind && !opts.keepArtistStep && (await request())?.state === 'choosing_artist' && (await t.prisma.staff.count({ where: { active: true } })) === 1)
      return says('כן', { intent: 'confirm' }, { ...(opts.at ? { at: opts.at } : {}), ...(opts.phrased ? { phrased: opts.phrased } : {}) });
    const turn = await t.prisma.botTurn.findFirst({ where: { conversationId: conversation.id }, orderBy: { createdAt: 'desc' } });
    return { outcome, reply: outcome.ran ? (turn?.replyText?.replace(WELCOME, '') ?? null) : null };
  };
  const question = async () => (await t.prisma.conversation.findUniqueOrThrow({ where: { id: conversation.id } })).botQuestion as { kind: string; options: { label: string; value: string }[] } | null;
  return { customer: row, conversation, says, request, question };
}

/** `d.m` of a date, as a customer writes it. */
export const dm = (d: Date) => `${d.getDate()}.${d.getMonth() + 1}`;
