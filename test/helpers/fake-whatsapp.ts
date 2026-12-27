import { domainError } from '../../src/platform/common/errors/domain-error.js';
import type { NewTemplate, TemplateManagementClient } from '../../src/integrations/whatsapp/template-management.client.js';
import type { SendCarouselParams, SendLocationParams, SendReactionParams, WhatsAppClient } from '../../src/integrations/whatsapp/whatsapp.client.js';
import type { MetaMessageTemplate } from '../../src/integrations/whatsapp/whatsapp.types.js';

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
  sentLocations: SendLocationParams[] = [];
  sentCarousels: SendCarouselParams[] = [];
  sentReactions: SendReactionParams[] = [];
  /** Thrown by a carousel only, as when Meta does not take one of its pictures. */
  refuseCarouselWith: Error | null = null;
  templates: unknown[] = [];
  /** What `getPhoneNumberInfo` answers; null makes it fail, as Meta does for bad credentials. */
  phoneInfo: { displayPhoneNumber: string; verifiedName: string } | null = { displayPhoneNumber: '+972 50-123-4567', verifiedName: 'Inkmind' };
  /** The account's templates as Meta lists them, whatever their status: a created one is added, a deleted one leaves. */
  onMeta: MetaMessageTemplate[] = [];
  createdTemplates: NewTemplate[] = [];
  deletedTemplates: { id: string; name: string }[] = [];
  /** What Meta answers a new template with. */
  createAnswer = { status: 'PENDING', category: 'UTILITY' };
  failCreateWith: Error | null = null;
  failListWith: Error | null = null;
  failDeleteWith: Error | null = null;
  /** False: the account has no business account id, so its templates cannot be read or changed. */
  manages = true;
  private counter = 0;

  isConfigured = () => this.configured;
  managesTemplates = () => this.manages;

  metaTemplates = (): TemplateManagementClient => {
    if (!this.manages) throw domainError('whatsapp_not_configured');
    return this.management;
  };

  private readonly management: TemplateManagementClient = {
    list: async () => {
      if (this.failListWith) throw this.failListWith;
      return this.onMeta;
    },
    create: async (template) => {
      if (this.failCreateWith) throw this.failCreateWith;
      this.createdTemplates.push(template);
      const id = `TPL${++this.counter}`;
      this.onMeta.push({ id, name: template.name, language: template.language, ...this.createAnswer, components: [{ type: 'BODY', text: template.text }] });
      return { id, ...this.createAnswer };
    },
    remove: async (id, name) => {
      if (this.failDeleteWith) throw this.failDeleteWith;
      this.deletedTemplates.push({ id, name });
      this.onMeta = this.onMeta.filter((t) => t.id !== id);
    },
  };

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
      sendLocation: async (params: SendLocationParams) => {
        if (this.failSendWith) throw this.failSendWith;
        this.sentLocations.push(params);
        return { wamid: `wamid.LOC${++this.counter}` };
      },
      sendReaction: async (params: SendReactionParams) => {
        if (this.failSendWith) throw this.failSendWith;
        this.sentReactions.push(params);
        return { wamid: `wamid.REACT${++this.counter}` };
      },
      sendCarousel: async (params: SendCarouselParams) => {
        if (this.failSendWith ?? this.refuseCarouselWith) throw (this.failSendWith ?? this.refuseCarouselWith)!;
        this.sentCarousels.push(params);
        return { wamid: `wamid.CAR${++this.counter}` };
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
    this.sentLocations = [];
    this.sentCarousels = [];
    this.sentReactions = [];
    this.refuseCarouselWith = null;
    this.templates = [];
    this.phoneInfo = { displayPhoneNumber: '+972 50-123-4567', verifiedName: 'Inkmind' };
    this.onMeta = [];
    this.createdTemplates = [];
    this.deletedTemplates = [];
    this.createAnswer = { status: 'PENDING', category: 'UTILITY' };
    this.failCreateWith = null;
    this.failListWith = null;
    this.failDeleteWith = null;
    this.manages = true;
  }
}
