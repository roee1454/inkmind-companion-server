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
  private counter = 0;

  isConfigured = () => this.configured;

  client = (): WhatsAppClient =>
    ({
      sendText: async (params: {
        to: string;
        body: string;
        replyToWamid?: string;
      }) => {
        this.sentText.push(params);
        return { wamid: `wamid.OUT${++this.counter}` };
      },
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
