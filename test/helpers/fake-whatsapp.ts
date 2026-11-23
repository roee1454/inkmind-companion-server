import type { ConversationTurnJobData } from '../../src/modules/conversation-turns/conversation-turn.queue.js';
import type { WhatsAppClient } from '../../src/integrations/whatsapp/whatsapp.client.js';

/** WhatsApp without the network: records what would be sent and serves canned media. */
export class FakeWhatsAppGateway {
  configured = true;
  sentText: { to: string; body: string; replyToWamid?: string }[] = [];
  typing: string[] = [];
  /** media id -> bytes served by `downloadMedia`. */
  media = new Map<string, { mime: string; bytes: Buffer }>();
  failMediaDownload = false;
  /** When set, every send fails with it (e.g. a `WhatsAppApiError` 131047 for a closed window). */
  failSendWith: Error | null = null;
  /** Like `failSendWith`, for free text only (a template still goes through). */
  failTextWith: Error | null = null;
  sentTemplates: {
    to: string;
    templateName: string;
    languageCode?: string;
    components?: unknown;
  }[] = [];
  uploads = 0;
  templates: unknown[] = [];
  private counter = 0;

  isConfigured = () => this.configured;

  client = (): WhatsAppClient =>
    ({
      sendText: async (params: {
        to: string;
        body: string;
        replyToWamid?: string;
      }) => {
        if (this.failSendWith ?? this.failTextWith)
          throw this.failSendWith ?? this.failTextWith;
        this.sentText.push(params);
        return { wamid: `wamid.OUT${++this.counter}` };
      },
      sendTemplate: async (params: {
        to: string;
        templateName: string;
        languageCode?: string;
        components?: unknown;
      }) => {
        if (this.failSendWith) throw this.failSendWith;
        this.sentTemplates.push(params);
        return { wamid: `wamid.TPL${++this.counter}` };
      },
      uploadMedia: async () => ({ mediaId: `UP${++this.uploads}` }),
      sendMedia: async () => ({ wamid: `wamid.MEDIA${++this.counter}` }),
      getApprovedTemplates: async () => this.templates,
      sendTypingIndicator: async (wamid: string) => {
        this.typing.push(wamid);
      },
      getMediaUrl: async (mediaId: string) => {
        if (this.failMediaDownload) throw new Error('boom');
        return {
          url: `https://media.test/${mediaId}`,
          mimeType: this.media.get(mediaId)?.mime ?? null,
        };
      },
      downloadMedia: async (url: string) => {
        const id = url.split('/').pop() as string;
        const entry = this.media.get(id);
        return new Blob([new Uint8Array(entry?.bytes ?? Buffer.from(''))]);
      },
    }) as unknown as WhatsAppClient;

  reset(): void {
    this.configured = true;
    this.sentText = [];
    this.typing = [];
    this.media.clear();
    this.failMediaDownload = false;
    this.failSendWith = null;
    this.failTextWith = null;
    this.sentTemplates = [];
    this.uploads = 0;
    this.templates = [];
  }
}

/** The turn queue without Redis: remembers the jobs it was given. */
export class FakeTurnQueue {
  jobs: ConversationTurnJobData[] = [];
  enqueueTurn = async (data: ConversationTurnJobData) => {
    this.jobs.push(data);
  };
  createConnection = () => {
    throw new Error('no Redis in tests');
  };
  reset(): void {
    this.jobs = [];
  }
}
