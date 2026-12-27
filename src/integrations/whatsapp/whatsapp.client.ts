/**
 * Thin Meta Graph API client for WhatsApp Cloud API. Constructed per-call from the
 * `settings` singleton's credentials (a factory, not a module singleton) so
 * "test connection" can validate candidate credentials before they're saved.
 */
import type {
  MetaMessageTemplate,
  WhatsAppCredentials,
} from './whatsapp.types.js';
import { normalizePhoneForWhatsApp } from '../../platform/common/phone/phone.js';

/** A business-scoped user id (BSUID): a country code, a dot, then letters and digits (`IL.1349...`). */
export function isWhatsAppUserId(address: string): boolean {
  return /^[A-Z]{2}\.[A-Za-z0-9]+$/.test(address);
}

/** Who a message goes to: a phone number as `to`, a user known only by a BSUID as `recipient`. */
export function recipientOf(address: string): { to: string } | { recipient: string } {
  return isWhatsAppUserId(address) ? { recipient: address } : { to: normalizePhoneForWhatsApp(address) };
}

/** v25.0 is available until July 2028 (v21.0, used before, expires 2027-01-21). Change it here and in nowhere else. */
export const GRAPH_BASE = 'https://graph.facebook.com/v25.0';
/** A send that has no answer by then is given up, and not retried: Meta may have taken it. */
const SEND_TIMEOUT_MS = 20_000;

/** Typed wrapper around Graph's error envelope so callers can branch on `code`
 *  (e.g. 131047 = 24h window closed / re-engagement required). */
export class WhatsAppApiError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly title: string | null,
    readonly httpStatus: number,
    /** Meta's own explanation for a person (`error_user_msg`), where it gives one: a refused template has it. */
    readonly userMessage: string | null = null,
  ) {
    super(message);
    this.name = 'WhatsAppApiError';
  }
}

/** Graph error code for "message sent outside the 24h customer-service window". */
export const ERROR_REENGAGEMENT_REQUIRED = 131047;
/** A development number that is not on the Meta test recipients list. */
export const ERROR_PROXIMITY_TEST_RECIPIENT = 131030;

interface GraphErrorEnvelope {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    error_user_msg?: string;
  };
}

export async function throwGraphError(res: Response): Promise<never> {
  let body: GraphErrorEnvelope = {};
  try {
    body = (await res.json()) as GraphErrorEnvelope;
  } catch {
    // non-JSON error body; fall through with the status line
  }
  const err = body.error;
  throw new WhatsAppApiError(
    err?.message ?? `WhatsApp API request failed (HTTP ${res.status})`,
    err?.code ?? null,
    err?.type ?? null,
    res.status,
    err?.error_user_msg ?? null,
  );
}

export interface SendTextParams {
  to: string;
  body: string;
  replyToWamid?: string;
}

export interface SendMediaParams {
  to: string;
  type: 'image' | 'video' | 'audio' | 'document' | 'sticker';
  mediaId?: string;
  link?: string;
  caption?: string;
  filename?: string;
  replyToWamid?: string;
  /** Audio only: shown as a voice note (play button, waveform). Needs Ogg Opus, mono. */
  voice?: boolean;
}

/** A location pin, opened in the customer's maps app. */
export interface SendLocationParams {
  to: string;
  latitude: number;
  longitude: number;
  name: string;
  address: string;
}

/** An emoji on one message; an empty one takes the reaction back. */
export interface SendReactionParams {
  to: string;
  messageId: string;
  emoji: string;
}

/** Cards to swipe through, each a picture and a link button (2 to 10 of them). */
export interface SendCarouselParams {
  to: string;
  bodyText: string;
  cards: { picture: string; text: string; button: string; url: string }[];
}

export type TemplateParameter =
  | { type: 'text'; text: string }
  | {
      type: 'currency';
      currency: { fallback_value: string; code: string; amount_1000: number };
    }
  | { type: 'date_time'; date_time: { fallback_value: string } }
  | { type: 'image'; image: { id?: string; link?: string } }
  | {
      type: 'document';
      document: { id?: string; link?: string; filename?: string };
    }
  | { type: 'video'; video: { id?: string; link?: string } };

export interface TemplateComponent {
  type: 'header' | 'body' | 'button';
  sub_type?: 'quick_reply' | 'url';
  index?: string | number;
  parameters: TemplateParameter[];
}

export interface SendTemplateParams {
  to: string;
  templateName: string;
  languageCode?: string;
  components?: TemplateComponent[];
}

export interface WhatsAppClientOptions {
  retryDelays?: number[];
}

export interface SendResult {
  wamid: string;
}

export interface PhoneNumberInfo {
  displayPhoneNumber: string;
  verifiedName: string;
}

/** Network failures that happen before the request reaches Meta: sending again cannot deliver twice. */
const NEVER_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

/**
 * Meta has no idempotency key, so a send is retried only when it surely did not go out: Meta answered 5xx or 429,
 * or the connection was never made. A reset or a timeout after the request left may have delivered it.
 */
export function isRetryableError(err: unknown): boolean {
  if (err instanceof WhatsAppApiError) {
    return err.httpStatus >= 500 || err.httpStatus === 429;
  }
  const cause = (err as { cause?: { code?: unknown } } | null)?.cause;
  return typeof cause?.code === 'string' && NEVER_SENT.has(cause.code);
}

const DEFAULT_RETRY_DELAYS =
  process.env.NODE_ENV === 'test' ? [5, 10, 15] : [500, 1500, 3000];

export function createWhatsAppClient(
  creds: WhatsAppCredentials,
  options?: WhatsAppClientOptions,
) {
  const graphBase = creds.graphUrl ?? GRAPH_BASE;
  const authHeader = { Authorization: `Bearer ${creds.accessToken}` };
  const retryDelays = options?.retryDelays ?? DEFAULT_RETRY_DELAYS;

  async function postMessage(
    payload: Record<string, unknown>,
  ): Promise<SendResult> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const res = await fetch(
          `${graphBase}/${creds.phoneNumberId}/messages`,
          {
            method: 'POST',
            headers: { ...authHeader, 'Content-Type': 'application/json' },
            body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
          },
        );
        if (!res.ok) await throwGraphError(res);
        const data = (await res.json()) as { messages?: { id?: string }[] };
        return { wamid: data.messages?.[0]?.id ?? '' };
      } catch (err: unknown) {
        lastError = err;
        const canRetry = attempt < retryDelays.length && isRetryableError(err);
        if (!canRetry) {
          throw err;
        }
        const delay = retryDelays[attempt];
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
    throw lastError;
  }

  return {
    async sendText(params: SendTextParams): Promise<SendResult> {
      return postMessage({
        recipient_type: 'individual',
        ...recipientOf(params.to),
        type: 'text',
        text: { body: params.body, preview_url: false },
        ...(params.replyToWamid
          ? { context: { message_id: params.replyToWamid } }
          : {}),
      });
    },

    async sendTemplate(params: SendTemplateParams): Promise<SendResult> {
      return postMessage({
        recipient_type: 'individual',
        ...recipientOf(params.to),
        type: 'template',
        template: {
          name: params.templateName,
          language: { code: params.languageCode || 'he' },
          ...(params.components && params.components.length > 0
            ? { components: params.components }
            : {}),
        },
      });
    },

    async sendMedia(params: SendMediaParams): Promise<SendResult> {
      const mediaObject: Record<string, unknown> = {};
      if (params.mediaId) mediaObject.id = params.mediaId;
      else if (params.link) mediaObject.link = params.link;
      if (
        params.caption &&
        params.type !== 'sticker' &&
        params.type !== 'audio'
      ) {
        mediaObject.caption = params.caption;
      }
      if (params.filename && params.type === 'document')
        mediaObject.filename = params.filename;
      if (params.voice && params.type === 'audio') mediaObject.voice = true;

      return postMessage({
        recipient_type: 'individual',
        ...recipientOf(params.to),
        type: params.type,
        [params.type]: mediaObject,
        ...(params.replyToWamid
          ? { context: { message_id: params.replyToWamid } }
          : {}),
      });
    },

    async sendLocation({ to, ...location }: SendLocationParams): Promise<SendResult> {
      return postMessage({ recipient_type: 'individual', ...recipientOf(to), type: 'location', location });
    },

    async sendReaction(params: SendReactionParams): Promise<SendResult> {
      return postMessage({
        recipient_type: 'individual',
        ...recipientOf(params.to),
        type: 'reaction',
        reaction: { message_id: params.messageId, emoji: params.emoji },
      });
    },

    async sendCarousel(params: SendCarouselParams): Promise<SendResult> {
      return postMessage({
        recipient_type: 'individual',
        ...recipientOf(params.to),
        type: 'interactive',
        interactive: {
          type: 'carousel',
          body: { text: params.bodyText },
          action: {
            cards: params.cards.map((c, i) => ({
              card_index: i,
              type: 'cta_url',
              header: { type: 'image', image: { link: c.picture } },
              body: { text: c.text },
              action: { name: 'cta_url', parameters: { display_text: c.button, url: c.url } },
            })),
          },
        },
      });
    },

    async markRead(wamid: string): Promise<void> {
      const res = await fetch(`${graphBase}/${creds.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          status: 'read',
          message_id: wamid,
        }),
      });
      if (!res.ok) await throwGraphError(res);
    },

    /** Marks the inbound message read AND shows a typing indicator — Meta couples the two
     *  (`typing_indicator` requires `status: "read"` in the same call, per the Cloud API
     *  docs). The indicator auto-dismisses when a reply is sent or after 25 seconds,
     *  which covers this app's debounce-plus-model-turn window. Only call when a reply
     *  is actually coming — Meta flags indicator-without-reply as bad UX. */
    async sendTypingIndicator(wamid: string): Promise<void> {
      const res = await fetch(`${graphBase}/${creds.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          status: 'read',
          message_id: wamid,
          typing_indicator: { type: 'text' },
        }),
      });
      if (!res.ok) await throwGraphError(res);
    },

    /** Uploads a file to WhatsApp, returning a Media ID reusable for 30 days. A voice note's name must end in `.ogg`. */
    async uploadMedia(
      file: Blob,
      mimeType: string,
      filename = 'upload',
    ): Promise<{ mediaId: string }> {
      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('type', mimeType);
      form.append('file', file, filename);
      const res = await fetch(`${graphBase}/${creds.phoneNumberId}/media`, {
        method: 'POST',
        headers: authHeader,
        body: form,
      });
      if (!res.ok) await throwGraphError(res);
      const data = (await res.json()) as { id?: string };
      return { mediaId: data.id ?? '' };
    },

    /** Resolves a Media ID to a short-lived authenticated download URL. */
    async getMediaUrl(
      mediaId: string,
    ): Promise<{ url: string; mimeType: string | null }> {
      const res = await fetch(`${graphBase}/${mediaId}`, {
        headers: authHeader,
      });
      if (!res.ok) await throwGraphError(res);
      const data = (await res.json()) as { url?: string; mime_type?: string };
      return { url: data.url ?? '', mimeType: data.mime_type ?? null };
    },

    /** Downloads media binary from a URL returned by `getMediaUrl` (auth required). */
    async downloadMedia(url: string): Promise<Blob> {
      const res = await fetch(url, { headers: authHeader });
      if (!res.ok) await throwGraphError(res);
      return res.blob();
    },

    /** Cheap read-only call used by "test connection" to validate credentials. */
    async getPhoneNumberInfo(): Promise<PhoneNumberInfo> {
      const res = await fetch(
        `${graphBase}/${creds.phoneNumberId}?fields=display_phone_number,verified_name`,
        { headers: authHeader },
      );
      if (!res.ok) await throwGraphError(res);
      const data = (await res.json()) as {
        display_phone_number?: string;
        verified_name?: string;
      };
      return {
        displayPhoneNumber: data.display_phone_number ?? '',
        verifiedName: data.verified_name ?? '',
      };
    },

    /** Fetches message templates approved by Meta for this WABA account. */
    async getApprovedTemplates(
      businessAccountId?: string,
    ): Promise<MetaMessageTemplate[]> {
      const wabaId = businessAccountId || creds.businessAccountId;
      if (!wabaId) {
        throw new Error(
          'חסר מזהה חשבון עסקי (WHATSAPP_BUSINESS_ACCOUNT_ID) למשיכת תבניות.',
        );
      }
      const res = await fetch(
        `${graphBase}/${wabaId}/message_templates?status=APPROVED&limit=100`,
        {
          headers: authHeader,
        },
      );
      if (!res.ok) await throwGraphError(res);
      const data = (await res.json()) as { data?: MetaMessageTemplate[] };
      return (data.data ?? []).filter((t) => t.status === 'APPROVED');
    },

    /** Sends a native WhatsApp interactive list menu (up to 10 rows). */
    async sendInteractiveList(params: {
      to: string;
      bodyText: string;
      buttonText: string;
      sections: Array<{
        title?: string;
        rows: Array<{ id: string; title: string; description?: string }>;
      }>;
      headerText?: string;
      footerText?: string;
      replyToWamid?: string;
    }): Promise<SendResult> {
      return postMessage({
        recipient_type: 'individual',
        to: params.to,
        type: 'interactive',
        interactive: {
          type: 'list',
          ...(params.headerText
            ? { header: { type: 'text', text: params.headerText } }
            : {}),
          body: { text: params.bodyText },
          ...(params.footerText ? { footer: { text: params.footerText } } : {}),
          action: {
            button: params.buttonText,
            sections: params.sections,
          },
        },
        ...(params.replyToWamid
          ? { context: { message_id: params.replyToWamid } }
          : {}),
      });
    },

    /** Sends native WhatsApp quick-reply buttons (up to 3 buttons). */
    async sendInteractiveButtons(params: {
      to: string;
      bodyText: string;
      buttons: Array<{ id: string; title: string }>;
      headerText?: string;
      footerText?: string;
      replyToWamid?: string;
    }): Promise<SendResult> {
      return postMessage({
        recipient_type: 'individual',
        to: params.to,
        type: 'interactive',
        interactive: {
          type: 'button',
          ...(params.headerText
            ? { header: { type: 'text', text: params.headerText } }
            : {}),
          body: { text: params.bodyText },
          ...(params.footerText ? { footer: { text: params.footerText } } : {}),
          action: {
            buttons: params.buttons.map((b) => ({
              type: 'reply',
              reply: {
                id: b.id,
                title: b.title,
              },
            })),
          },
        },
        ...(params.replyToWamid
          ? { context: { message_id: params.replyToWamid } }
          : {}),
      });
    },
  };
}

export type WhatsAppClient = ReturnType<typeof createWhatsAppClient>;
