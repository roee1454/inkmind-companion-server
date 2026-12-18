import { execFileSync } from 'node:child_process';
import { createHmac, randomUUID } from 'node:crypto';
import { WhatsAppApiError } from '../src/integrations/whatsapp/whatsapp.client.js';
import {
  makeConversation,
  makeCustomer,
  makeMessage,
} from './helpers/factories.js';
import {
  bearer,
  bootstrapOwner,
  createTestApp,
  resetDatabase,
  type SessionBody,
  type TestApp,
} from './helpers/test-app.js';

/** Two seconds of tone as AAC, what the iPhone app records. */
const recording = () =>
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=2',
    '-c:a',
    'aac',
    '-f',
    'adts',
    'pipe:1',
  ]);

/** The same as WhatsApp sends it: Ogg Opus. */
const whatsappVoice = () =>
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=300:duration=1',
    '-c:a',
    'libopus',
    '-f',
    'ogg',
    'pipe:1',
  ]);

describe('Voice notes (BC-070, e2e)', () => {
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

  const open = async () => {
    const customer = await makeCustomer(t, { name: 'דנה' });
    return makeConversation(t, customer.id, {
      status: 'bot_active',
      whatsappWindowExpiresAt: new Date(Date.now() + 3_600_000),
    });
  };
  const sendVoice = (
    conversationId: string,
    file: Buffer,
    fields: Record<string, string> = {},
  ) => {
    let req = t
      .http()
      .post(`/v1/conversations/${conversationId}/voice-notes`)
      .set(bearer(owner))
      .attach('file', file, 'note.m4a');
    for (const [key, value] of Object.entries(fields))
      req = req.field(key, value);
    return req;
  };

  describe('staff record and send', () => {
    it('reaches the customer as a WhatsApp voice note in Ogg Opus, with a player copy, length and waveform', async () => {
      const conversation = await open();
      const res = await sendVoice(conversation.id, recording()).expect(201);

      expect(res.body).toMatchObject({
        type: 'audio',
        body: '',
        senderType: 'staff',
        direction: 'outbound',
      });
      expect(res.body.audio.durationMs).toBeGreaterThan(1900);
      expect(res.body.audio.waveform).toHaveLength(40);
      expect(res.body.mediaUrl).toContain('voice.ogg.m4a');
      expect(res.body).not.toHaveProperty('transcript');

      expect(t.whatsapp.uploaded).toEqual([
        { mimeType: 'audio/ogg', filename: 'voice.ogg' },
      ]);
      expect(t.whatsapp.sentMedia).toEqual([
        expect.objectContaining({ type: 'audio', voice: true }),
      ]);
      const wamid = res.body.whatsappMessageId as string;
      const ogg = t.storage.objects.get(`messages/${wamid}/voice.ogg`);
      expect(ogg?.body.subarray(0, 4).toString()).toBe('OggS');
      expect(
        t.storage.objects.get(`messages/${wamid}/voice.ogg.m4a`)?.contentType,
      ).toBe('audio/mp4');

      const after = await t.prisma.conversation.findUniqueOrThrow({
        where: { id: conversation.id },
      });
      expect(after.control).toBe('staff');
    });

    it('still sends the recording, as audio, when WhatsApp refuses the voice flag', async () => {
      const conversation = await open();
      t.whatsapp.refuseVoiceWith = new WhatsAppApiError('(#100) Unexpected key "voice" on param "audio"', 100, null, 400);
      await sendVoice(conversation.id, recording()).expect(201);
      expect(t.whatsapp.sentMedia).toEqual([expect.objectContaining({ type: 'audio', voice: false })]);
    });

    it('sends once for a repeated client id', async () => {
      const conversation = await open();
      const clientId = randomUUID();
      const first = await sendVoice(conversation.id, recording(), {
        clientId,
      }).expect(201);
      const again = await sendVoice(conversation.id, recording(), {
        clientId,
      }).expect(201);
      expect(again.body.id).toBe(first.body.id);
      expect(t.whatsapp.sentMedia).toHaveLength(1);
    });

    it('refuses a file that is not a recording, and sends nothing', async () => {
      const conversation = await open();
      const res = await sendVoice(
        conversation.id,
        Buffer.from('not audio'),
      ).expect(415);
      expect(res.body.code).toBe('voice_note_unreadable');
      expect(t.whatsapp.sentMedia).toHaveLength(0);
    });

    it('needs a file', async () => {
      const conversation = await open();
      const res = await t
        .http()
        .post(`/v1/conversations/${conversation.id}/voice-notes`)
        .set(bearer(owner))
        .field('clientId', randomUUID())
        .expect(400);
      expect(res.body.code).toBe('file_required');
    });

    it('says the 24-hour window closed', async () => {
      const conversation = await open();
      t.whatsapp.failSendWith = new WhatsAppApiError(
        'Re-engagement message',
        131047,
        'x',
        400,
      );
      const res = await sendVoice(conversation.id, recording()).expect(409);
      expect(res.body.code).toBe('whatsapp_window_closed');
      expect(await t.prisma.message.count()).toBe(0);
    });
  });

  describe('transcripts stay with the bot', () => {
    it('never shows a voice note transcript in the chat', async () => {
      const conversation = await open();
      await makeMessage(t, conversation.id, {
        type: 'audio',
        body: '',
        transcript: 'הנה חכה, אני שולח כה תמונת השוואה',
        mediaKey: 'messages/wamid.V/v.ogg',
      });
      const res = await t
        .http()
        .get(`/v1/conversations/${conversation.id}/messages`)
        .set(bearer(owner))
        .expect(200);
      const [voice] = res.body.messages;
      expect(voice).toMatchObject({ type: 'audio', body: '', audio: null });
      expect(JSON.stringify(res.body)).not.toContain('תמונת השוואה');
    });
  });

  describe('customer voice notes', () => {
    const APP_SECRET = 'app-secret-test';
    const voiceEvent = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              field: 'messages',
              value: {
                contacts: [
                  { profile: { name: 'Jane' }, wa_id: '972501234567' },
                ],
                messages: [
                  {
                    from: '972501234567',
                    id: 'wamid.VOICE',
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    type: 'audio',
                    audio: {
                      id: 'MEDIAV',
                      mime_type: 'audio/ogg; codecs=opus',
                      voice: true,
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    };

    it('get a player copy, length and waveform after they are stored', async () => {
      t.whatsapp.media.set('MEDIAV', {
        mime: 'audio/ogg',
        bytes: whatsappVoice(),
      });
      const raw = JSON.stringify(voiceEvent);
      await t
        .http()
        .post('/v1/webhooks/whatsapp')
        .set('Content-Type', 'application/json')
        .set(
          'X-Hub-Signature-256',
          `sha256=${createHmac('sha256', APP_SECRET).update(raw).digest('hex')}`,
        )
        .send(raw)
        .expect(200);

      let message = await t.prisma.message.findFirstOrThrow({
        where: { whatsappMessageId: 'wamid.VOICE' },
      });
      for (let i = 0; i < 100 && !message.playbackKey; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        message = await t.prisma.message.findFirstOrThrow({
          where: { id: message.id },
        });
      }
      expect(message.playbackKey).toBe(`${message.mediaKey}.m4a`);
      expect(message.audioDurationMs).toBeGreaterThan(900);
      expect(message.audioWaveform).toHaveLength(40);
      expect(message.body).toBe('');
    });
  });
});
