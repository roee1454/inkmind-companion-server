import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizePhoneNumber, parseWebhookPayload } from './webhook-parser.js';
import {
  ERROR_REENGAGEMENT_REQUIRED,
  WhatsAppApiError,
  createWhatsAppClient,
  isRetryableError,
} from './whatsapp.client.js';

describe('normalizePhoneNumber', () => {
  it('prefixes a bare wa_id with +', () => {
    expect(normalizePhoneNumber('16315551234')).toBe('+16315551234');
  });
  it('leaves an already-E.164 number unchanged', () => {
    expect(normalizePhoneNumber('+16315551234')).toBe('+16315551234');
  });
});

describe('parseWebhookPayload', () => {
  it('parses an inbound text message', () => {
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ profile: { name: 'Jane' }, wa_id: '16315551234' }],
                messages: [
                  {
                    from: '16315551234',
                    id: 'wamid.A',
                    timestamp: '1683229471',
                    type: 'text',
                    text: { body: 'Hello' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const events = parseWebhookPayload(payload);
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e.kind).toBe('message');
    if (e.kind !== 'message') return;
    expect(e.wamid).toBe('wamid.A');
    expect(e.from).toBe('16315551234');
    expect(e.senderName).toBe('Jane');
    expect(e.message.type).toBe('text');
    expect(e.message.body).toBe('Hello');
  });

  it('parses an inbound image with media id and caption', () => {
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from: '16315551234',
                    id: 'wamid.B',
                    timestamp: '1',
                    type: 'image',
                    image: {
                      id: 'MEDIA1',
                      mime_type: 'image/jpeg',
                      caption: 'look',
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const e = parseWebhookPayload(payload)[0]!;
    if (e.kind !== 'message') throw new Error('expected message');
    expect(e.message.type).toBe('image');
    expect(e.message.body).toBe('look');
    expect(e.message.media).toEqual({
      mediaId: 'MEDIA1',
      mimeType: 'image/jpeg',
      filename: null,
    });
  });

  it('parses a status update', () => {
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                statuses: [
                  {
                    id: 'wamid.C',
                    status: 'delivered',
                    timestamp: '2',
                    recipient_id: '16315551234',
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const e = parseWebhookPayload(payload)[0]!;
    expect(e.kind).toBe('status');
    if (e.kind !== 'status') return;
    expect(e.wamid).toBe('wamid.C');
    expect(e.status).toBe('delivered');
    expect(e.recipientId).toBe('16315551234');
  });

  it('batches multiple events across entries/changes', () => {
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from: '1',
                    id: 'w1',
                    timestamp: '1',
                    type: 'text',
                    text: { body: 'a' },
                  },
                ],
              },
            },
          ],
        },
        {
          changes: [
            {
              value: {
                statuses: [{ id: 'w1', status: 'read', timestamp: '2' }],
              },
            },
          ],
        },
      ],
    };
    expect(parseWebhookPayload(payload)).toHaveLength(2);
  });

  it('ignores malformed / empty payloads', () => {
    expect(parseWebhookPayload({})).toEqual([]);
    expect(
      parseWebhookPayload({ entry: [{ changes: [{ value: {} }] }] }),
    ).toEqual([]);
  });

  it('folds template quick-reply button taps into the interactive type', () => {
    const payload = {
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    from: '1',
                    id: 'w',
                    timestamp: '1',
                    type: 'button',
                    button: { text: 'Yes', payload: 'X' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const e = parseWebhookPayload(payload)[0]!;
    if (e.kind !== 'message') throw new Error('expected message');
    expect(e.message.type).toBe('interactive');
    expect(e.message.body).toBe('Yes');
  });
});

describe('createWhatsAppClient error mapping', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sendText returns the wamid on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ messages: [{ id: 'wamid.OUT' }] }), {
            status: 200,
          }),
      ),
    );
    const client = createWhatsAppClient({
      phoneNumberId: 'PNID',
      accessToken: 'T',
    });
    const res = await client.sendText({ to: '+1', body: 'hi' });
    expect(res.wamid).toBe('wamid.OUT');
  });

  it('BC-070: sends a voice note as audio with voice: true, uploaded under an .ogg name', async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith('/media')
        ? new Response(JSON.stringify({ id: 'MEDIA1' }), { status: 200 })
        : new Response(JSON.stringify({ messages: [{ id: 'wamid.VOICE' }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const client = createWhatsAppClient({ phoneNumberId: 'PNID', accessToken: 'T' });
    const { mediaId } = await client.uploadMedia(new Blob([new Uint8Array([1])]), 'audio/ogg', 'voice.ogg');
    const form = (fetchMock.mock.calls[0] as unknown as [string, { body: FormData }])[1].body;
    expect((form.get('file') as File).name).toBe('voice.ogg');
    await client.sendMedia({ to: '+972501234567', type: 'audio', mediaId, voice: true });
    const sent = JSON.parse((fetchMock.mock.calls[1] as unknown as [string, { body: string }])[1].body);
    expect(sent.type).toBe('audio');
    expect(sent.audio).toEqual({ id: 'MEDIA1', voice: true });
  });

  it('surfaces Graph error 131047 as a typed WhatsAppApiError (the 24h-window branch)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                message: 'Re-engagement message',
                code: ERROR_REENGAGEMENT_REQUIRED,
                type: 'OAuthException',
              },
            }),
            { status: 400 },
          ),
      ),
    );
    const client = createWhatsAppClient({
      phoneNumberId: 'PNID',
      accessToken: 'T',
    });
    await expect(
      client.sendText({ to: '+1', body: 'hi' }),
    ).rejects.toMatchObject({
      name: 'WhatsAppApiError',
      code: ERROR_REENGAGEMENT_REQUIRED,
      httpStatus: 400,
    });
  });

  it('WhatsAppApiError is the error type thrown', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 500 })),
    );
    const client = createWhatsAppClient({
      phoneNumberId: 'PNID',
      accessToken: 'T',
    });
    await expect(
      client.sendText({ to: '+1', body: 'hi' }),
    ).rejects.toBeInstanceOf(WhatsAppApiError);
    // A 500 is retried with backoff, which takes longer than the default 5 s.
  }, 30_000);
});

/** Ported from cluster7-whatsapp-media.test.ts (bugs 50, 35, 31). */
describe('WhatsApp client: templates, retries and reactions', () => {
  afterEach(() => vi.unstubAllGlobals());
  const creds = { phoneNumberId: 'PN_TEST', accessToken: 'TOKEN_123' };

  it('bug 50: sendTemplate builds a valid Graph API template payload', async () => {
    let captured: unknown = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: { body: string }) => {
        captured = JSON.parse(init.body);
        return new Response(
          JSON.stringify({ messages: [{ id: 'wamid.TEMPLATE_123' }] }),
          { status: 200 },
        );
      }),
    );
    const components = [
      {
        type: 'body' as const,
        parameters: [
          { type: 'text' as const, text: 'דניאל' },
          { type: 'text' as const, text: 'יום שלישי 24/10' },
        ],
      },
    ];
    const res = await createWhatsAppClient(creds).sendTemplate({
      to: '972501234567',
      templateName: 'appointment_reminder_3d',
      languageCode: 'he',
      components,
    });
    expect(res.wamid).toBe('wamid.TEMPLATE_123');
    expect(captured).toMatchObject({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '972501234567',
      type: 'template',
      template: {
        name: 'appointment_reminder_3d',
        language: { code: 'he' },
        components,
      },
    });
  });

  it('bug 35: retries a transient 500 with backoff and succeeds on a later attempt', async () => {
    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        attempts++;
        return attempts < 3
          ? new Response('Internal Server Error', { status: 500 })
          : new Response(
              JSON.stringify({ messages: [{ id: 'wamid.RETRY_SUCCESS' }] }),
              { status: 200 },
            );
      }),
    );
    const client = createWhatsAppClient(creds, { retryDelays: [1, 1, 1] });
    const res = await client.sendText({
      to: '972501234567',
      body: 'בדיקת רשת',
    });
    expect(res.wamid).toBe('wamid.RETRY_SUCCESS');
    expect(attempts).toBe(3);
  });

  it('bug 35: does not retry a permanent client error such as the closed 24 h window', async () => {
    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        attempts++;
        return new Response(
          JSON.stringify({
            error: {
              message: 'Message sent outside 24 hours window',
              code: ERROR_REENGAGEMENT_REQUIRED,
              type: 'OAuthException',
            },
          }),
          { status: 400 },
        );
      }),
    );
    const client = createWhatsAppClient(creds, { retryDelays: [1, 1, 1] });
    await expect(
      client.sendText({ to: '972501234567', body: 'שלום' }),
    ).rejects.toThrow(WhatsAppApiError);
    expect(attempts).toBe(1);
  });

  it('isRetryableError: 5xx, 429 and failures to connect retry; 4xx and lost answers do not', () => {
    expect(isRetryableError(new WhatsAppApiError('500', 500, null, 500))).toBe(
      true,
    );
    expect(isRetryableError(new WhatsAppApiError('429', 429, null, 429))).toBe(
      true,
    );
    // The request may have reached Meta (a reset or a timeout after sending): a retry could send the message twice.
    expect(isRetryableError(new TypeError('fetch failed'))).toBe(false);
    expect(isRetryableError(new DOMException('timed out', 'TimeoutError'))).toBe(false);
    expect(
      isRetryableError(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })),
    ).toBe(true);
    expect(
      isRetryableError(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })),
    ).toBe(true);
    expect(
      isRetryableError(
        new WhatsAppApiError('Window closed', 131047, null, 400),
      ),
    ).toBe(false);
    expect(
      isRetryableError(
        new WhatsAppApiError('Invalid parameter', 100, null, 400),
      ),
    ).toBe(false);
  });

  const reactionPayload = (id: string, emoji: string) => ({
    object: 'whatsapp_business_account',
    entry: [
      {
        id: '12345',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: {
                display_phone_number: '123',
                phone_number_id: 'PN_TEST',
              },
              contacts: [{ profile: { name: 'שירה' }, wa_id: '972541112233' }],
              messages: [
                {
                  from: '972541112233',
                  id,
                  timestamp: '1700000000',
                  type: 'reaction',
                  reaction: { message_id: 'wamid.TARGET_BOT_MSG', emoji },
                },
              ],
            },
          },
        ],
      },
    ],
  });

  it('bug 31: a reaction is a message of its own that points at the message it reacts to', () => {
    const events = parseWebhookPayload(
      reactionPayload('wamid.REACTION_1', '❤️'),
    );
    expect(events).toHaveLength(1);
    const e = events[0]!;
    expect(e.kind).toBe('message');
    if (e.kind === 'message')
      expect(e.message).toMatchObject({
        type: 'reaction',
        body: '❤️',
        replyToWamid: 'wamid.TARGET_BOT_MSG',
      });
  });

  it('bug 31: removing a reaction arrives with an empty body', () => {
    const e = parseWebhookPayload(
      reactionPayload('wamid.REACTION_REMOVE', ''),
    )[0]!;
    if (e.kind === 'message')
      expect(e.message).toMatchObject({ type: 'reaction', body: '' });
  });

  it('getApprovedTemplates asks Graph for approved templates and drops the rest', async () => {
    let calledUrl = '';
    let auth = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async (url: string, init: { headers: { Authorization: string } }) => {
          calledUrl = url;
          auth = init.headers.Authorization;
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: '1',
                  name: 'tpl_approved_1',
                  status: 'APPROVED',
                  category: 'UTILITY',
                  language: 'he',
                },
                {
                  id: '2',
                  name: 'tpl_pending',
                  status: 'PENDING',
                  category: 'UTILITY',
                  language: 'he',
                },
                {
                  id: '3',
                  name: 'tpl_approved_2',
                  status: 'APPROVED',
                  category: 'MARKETING',
                  language: 'en_US',
                },
                {
                  id: '4',
                  name: 'tpl_rejected',
                  status: 'REJECTED',
                  category: 'UTILITY',
                  language: 'he',
                },
              ],
            }),
            { status: 200 },
          );
        },
      ),
    );
    const templates = await createWhatsAppClient({
      ...creds,
      businessAccountId: 'WABA_456',
    }).getApprovedTemplates();
    expect(calledUrl).toContain(
      'https://graph.facebook.com/v25.0/WABA_456/message_templates?status=APPROVED',
    );
    expect(auth).toBe('Bearer TOKEN_123');
    expect(templates.map((t) => t.name)).toEqual([
      'tpl_approved_1',
      'tpl_approved_2',
    ]);
  });

  it('getApprovedTemplates says what is missing when there is no business account id', async () => {
    await expect(
      createWhatsAppClient(creds).getApprovedTemplates(),
    ).rejects.toThrow(
      'חסר מזהה חשבון עסקי (WHATSAPP_BUSINESS_ACCOUNT_ID) למשיכת תבניות.',
    );
  });
});
