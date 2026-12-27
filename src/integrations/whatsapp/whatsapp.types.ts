/**
 * WhatsApp Cloud API — wire-format and normalized domain types.
 *
 * The raw `Webhook*` types mirror Meta's payload shapes (see
 * `.claude/skills/whatsapp-cloud-api/references/WEBHOOKS.md`). They are intentionally
 * loose (optional everywhere) because Meta batches unrelated event kinds into the same
 * envelope and omits keys that don't apply. `webhook.ts` is the single place that
 * translates these into the strict `WhatsAppInboundEvent` domain shape the rest of the
 * app consumes.
 */

// --- our persisted enums (must match the Pocketbase `messages` collection) ---

export type MessageType =
  | 'text'
  | 'image'
  | 'audio'
  | 'video'
  | 'document'
  | 'sticker'
  | 'location'
  | 'contacts'
  | 'interactive'
  | 'template'
  | 'reaction';

export type MessageStatus = 'sent' | 'delivered' | 'read' | 'failed';

// --- raw webhook wire format ---

export interface WebhookPayload {
  object?: string;
  entry?: WebhookEntry[];
}

interface WebhookEntry {
  id?: string;
  changes?: WebhookChange[];
}

interface WebhookChange {
  field?: string;
  value?: WebhookValue;
}

interface WebhookValue {
  messaging_product?: string;
  metadata?: { display_phone_number?: string; phone_number_id?: string };
  contacts?: RawContact[];
  messages?: RawMessage[];
  statuses?: RawStatus[];
  /** `smb_message_echoes`: what the studio sent from the WhatsApp Business app on the same number (coexistence). */
  message_echoes?: RawEcho[];
  /** Account, template and quality changes (`account_update`, `message_template_status_update`, ...). */
  event?: string;
  [key: string]: unknown;
}

interface RawContact {
  profile?: { name?: string; username?: string };
  wa_id?: string;
  /** Business-scoped user id (BSUID): present for every user, the only id of one who hides the number behind a username. */
  user_id?: string;
}

interface RawEcho {
  from?: string;
  to?: string;
  to_user_id?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: RawMedia;
  video?: RawMedia;
  document?: RawMedia & { filename?: string };
  reaction?: { message_id?: string; emoji?: string };
}

export interface RawMessage {
  from?: string;
  /** The sender's BSUID; `from` is missing when the user hides the number behind a username. */
  from_user_id?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  context?: { from?: string; id?: string; forwarded?: boolean; frequently_forwarded?: boolean };
  text?: { body?: string };
  image?: RawMedia;
  video?: RawMedia;
  audio?: RawMedia & { voice?: boolean };
  document?: RawMedia & { filename?: string };
  sticker?: RawMedia;
  location?: {
    latitude?: number;
    longitude?: number;
    name?: string;
    address?: string;
  };
  contacts?: unknown[];
  interactive?: {
    type?: string;
    button_reply?: { id?: string; title?: string };
    list_reply?: { id?: string; title?: string; description?: string };
  };
  button?: { text?: string; payload?: string };
  reaction?: { message_id?: string; emoji?: string };
  referral?: RawReferral;
  /** Kinds Cloud API cannot carry (an edit, a poll, a view-once photo...) arrive as `unsupported` with the kind here. */
  unsupported?: { type?: string };
  /** `user_changed_number` (the new number in `wa_id`) or `user_changed_user_id` (the new BSUID in `user_id`). */
  system?: { body?: string; type?: string; wa_id?: string; user_id?: string; previous_user_id?: string };
  errors?: RawError[];
}

export interface RawReferral {
  source_url?: string;
  source_id?: string;
  source_type?: 'ad' | 'post' | string;
  headline?: string;
  body?: string;
  media_type?: string;
  image_url?: string;
  video_url?: string;
  thumbnail_url?: string;
  ctwa_clid?: string;
}

interface RawMedia {
  id?: string;
  mime_type?: string;
  sha256?: string;
  caption?: string;
}

interface RawStatus {
  id?: string;
  status?: string;
  timestamp?: string;
  recipient_id?: string;
  recipient_user_id?: string;
  errors?: RawError[];
}

export interface RawError {
  code?: number;
  title?: string;
  message?: string;
  error_data?: { details?: string };
}

// --- normalized domain events (what `parseWebhookPayload` returns) ---

export interface InboundMedia {
  mediaId: string;
  mimeType: string | null;
  filename: string | null;
}

export interface ParsedInboundMessage {
  type: MessageType;
  /** Human-readable text: message body, media caption, or a description of the payload. */
  body: string;
  media: InboundMedia | null;
  location: {
    latitude: number;
    longitude: number;
    name: string | null;
    address: string | null;
  } | null;
  /** wamid of the message this one replies to (context.id), if any. */
  replyToWamid: string | null;
  referral?: RawReferral;
  /**
   * What WhatsApp says this is when our type does not cover it: `edit`, `poll_creation` and the other `unsupported`
   * kinds, `audio_file` (an audio file, not a recorded voice note). Null for an ordinary message.
   */
  platformKind: string | null;
  /** The customer forwarded it: someone else's words, not their own. */
  forwarded: boolean;
}

/** The business phone number an event belongs to (`metadata.phone_number_id`); null when Meta left it out. */
interface OnNumber {
  phoneNumberId: string | null;
}

export type WhatsAppInboundEvent =
  | (OnNumber & {
      kind: 'message';
      wamid: string;
      /** Sender wa_id as delivered by Meta — E.164 digits, no leading '+'. Null for a user known only by a username. */
      from: string | null;
      /** The sender's business-scoped user id (BSUID), when Meta sends one. */
      userId: string | null;
      /** Unix seconds as a string, exactly as Meta sends it. */
      timestamp: string;
      senderName: string | null;
      message: ParsedInboundMessage;
    })
  | (OnNumber & {
      kind: 'status';
      /** wamid of the original outbound message this status refers to. */
      wamid: string;
      status: string;
      timestamp: string;
      recipientId: string | null;
      errors: RawError[];
    })
  | (OnNumber & {
      /** The studio wrote to a customer from the WhatsApp Business app on the same number (coexistence). */
      kind: 'echo';
      wamid: string;
      /** The customer's wa_id (digits) or BSUID. */
      to: string;
      timestamp: string;
      type: string;
      body: string;
      /** A reaction's target; its emoji is the body, empty when it was taken back. Null for any other type. */
      reactsToWamid: string | null;
    })
  | (OnNumber & {
      /** The customer changed their phone number or their BSUID. */
      kind: 'identity';
      wamid: string;
      change: 'number' | 'user_id';
      /** The old wa_id (digits) or old BSUID. */
      previous: string;
      /** The new wa_id (digits) or new BSUID. */
      next: string;
    })
  | (OnNumber & {
      /** A change to the account, a template or the number's quality: something staff must know about. */
      kind: 'account';
      wamid: string;
      field: string;
      event: string | null;
      /** The few values of the payload that say what happened (template name, reason, new category...). */
      details: Record<string, string>;
    });

export interface WhatsAppCredentials {
  phoneNumberId: string;
  accessToken: string;
  businessAccountId?: string;
  /** Overrides Meta's Graph API base URL. */
  graphUrl?: string;
}

// --- Meta WhatsApp Business Management API types ---

export interface MetaTemplateComponent {
  type: 'HEADER' | 'BODY' | 'FOOTER' | 'BUTTONS' | string;
  format?: 'TEXT' | 'IMAGE' | 'DOCUMENT' | 'VIDEO' | string;
  text?: string;
  example?: {
    body_text?: string[][];
    header_text?: string[];
  };
  buttons?: Array<{
    type: string;
    text: string;
    url?: string;
    phone_number?: string;
  }>;
}

export interface MetaMessageTemplate {
  id: string;
  name: string;
  status: string;
  category: string;
  language: string;
  components: MetaTemplateComponent[];
  /** Why Meta refused it (`INVALID_FORMAT`, `PROMOTIONAL`...); `NONE` or missing otherwise. */
  rejected_reason?: string;
}

export interface UIMetaTemplate {
  id: string;
  name: string;
  displayName: string;
  description: string;
  language: string;
  category: string;
  status: string;
  bodyText: string;
  params: Array<{
    index: number;
    label: string;
    placeholder: string;
    example?: string;
  }>;
}
