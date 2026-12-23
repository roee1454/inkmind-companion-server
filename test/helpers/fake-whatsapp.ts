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
  /** Thrown by a media send that carries the voice flag, as a Graph version that does not know it would. */
  refuseVoiceWith: Error | null = null;
  sentTemplates: {
    to: string;
    templateName: string;
    languageCode?: string;
    components?: unknown;
  }[] = [];
  uploads = 0;
  /** What each upload was called and its type, in order. */
  uploaded: { mimeType: string; filename?: string }[] = [];
  sentMedia: { to: string; type: string; mediaId?: string; caption?: string; filename?: string; voice?: boolean }[] = [];
  templates: unknown[] = [];
  /** What `getPhoneNumberInfo` answers; null makes it fail, as Meta does for bad credentials. */
  phoneInfo: { displayPhoneNumber: string; verifiedName: string } | null = { displayPhoneNumber: '+972 50-123-4567', verifiedName: 'Inkmind' };
  private counter = 0;

  isConfigured = () => this.configured;

  client = (): WhatsAppClient =>
    ({
      sendText: async (params: {
        to: string;
        body: string;
        replyToWamid?: string;
      }) => {
        if (this.failSendWith) throw this.failSendWith;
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
      uploadMedia: async (_file: Blob, mimeType: string, filename?: string) => {
        if (this.failSendWith) throw this.failSendWith;
        this.uploaded.push({ mimeType, filename });
        return { mediaId: `UP${++this.uploads}` };
      },
      sendMedia: async (params: { to: string; type: string; mediaId?: string; caption?: string; filename?: string; voice?: boolean }) => {
        if (this.failSendWith) throw this.failSendWith;
        if (params.voice && this.refuseVoiceWith) throw this.refuseVoiceWith;
        this.sentMedia.push(params);
        return { wamid: `wamid.MEDIA${++this.counter}` };
      },
      getApprovedTemplates: async () => this.templates,
      getPhoneNumberInfo: async () => {
        if (!this.phoneInfo) throw new Error('boom');
        return this.phoneInfo;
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
    this.failSendWith = null;
    this.refuseVoiceWith = null;
    this.sentTemplates = [];
    this.uploads = 0;
    this.uploaded = [];
    this.sentMedia = [];
    this.templates = [];
    this.phoneInfo = { displayPhoneNumber: '+972 50-123-4567', verifiedName: 'Inkmind' };
  }
}
