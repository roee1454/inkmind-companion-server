/**
 * Pure webhook parsing/normalization — no I/O, so it's trivially unit-testable.
 *
 * Cloud API never echoes our own API sends back as inbound `messages[]` (delivery acks come separately in
 * `statuses[]`). What the studio sends from the WhatsApp Business app on the same number (coexistence) arrives
 * apart, as `smb_message_echoes`. A user who hides the number behind a username has no `from`/`wa_id`, only a
 * business-scoped user id (BSUID).
 */
import type {
  MessageType,
  ParsedInboundMessage,
  RawMessage,
  WebhookPayload,
  WhatsAppInboundEvent,
} from './whatsapp.types.js';

export { normalizePhoneNumber } from '../../platform/common/phone/phone.js';

type RawContact = { profile?: { name?: string; username?: string }; wa_id?: string; user_id?: string };

/** The payload keys that say what happened in an account, template or quality change. */
const ACCOUNT_DETAIL_KEYS = [
  'event',
  'message_template_id',
  'message_template_name',
  'message_template_language',
  'reason',
  'previous_category',
  'new_category',
  'correct_category',
  'new_quality_score',
  'current_limit',
  'old_limit',
  'new_limit',
  'display_phone_number',
  'ban_info',
  'violation_info',
  'alert_type',
  'alert_severity',
  'alert_description',
  'disable_info',
  'other_info',
] as const;

/** Walks the (possibly batched) webhook envelope and yields one normalized event per message, status, echo
 *  or account change across every entry/change. */
export function parseWebhookPayload(body: unknown): WhatsAppInboundEvent[] {
  const payload = body as WebhookPayload;
  const events: WhatsAppInboundEvent[] = [];

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      if (!value) continue;
      const phoneNumberId = value.metadata?.phone_number_id ?? null;
      const field = change.field ?? 'messages';

      if (field !== 'messages' && field !== 'smb_message_echoes') {
        events.push(accountEvent(field, value as Record<string, unknown>, phoneNumberId, entry.id));
        continue;
      }

      const contacts = (value.contacts ?? []) as RawContact[];
      for (const message of value.messages ?? []) {
        const from = message.from ?? null;
        const userId = message.from_user_id ?? null;
        if (!message.id || (!from && !userId)) continue;
        if (message.type === 'system') {
          const identity = identityEvent(message, phoneNumberId);
          if (identity) events.push(identity);
          continue;
        }
        const contact = contacts.find((c) => (from && c.wa_id === from) || (userId && c.user_id === userId)) ?? contacts[0];
        events.push({
          kind: 'message',
          phoneNumberId,
          wamid: message.id,
          from,
          userId,
          timestamp: message.timestamp ?? String(Math.floor(Date.now() / 1000)),
          senderName: contact?.profile?.name ?? contact?.profile?.username ?? null,
          message: parseInboundMessage(message),
        });
      }

      for (const status of value.statuses ?? []) {
        if (!status.id || !status.status) continue;
        events.push({
          kind: 'status',
          phoneNumberId,
          wamid: status.id,
          status: status.status,
          timestamp: status.timestamp ?? String(Math.floor(Date.now() / 1000)),
          recipientId: status.recipient_id ?? status.recipient_user_id ?? null,
          errors: status.errors ?? [],
        });
      }

      for (const echo of value.message_echoes ?? []) {
        const to = echo.to ?? echo.to_user_id;
        if (!echo.id || !to || !echo.type) continue;
        const media = echo.type === 'image' || echo.type === 'video' || echo.type === 'document' ? echo[echo.type] : undefined;
        events.push({
          kind: 'echo',
          phoneNumberId,
          wamid: echo.id,
          to,
          timestamp: echo.timestamp ?? String(Math.floor(Date.now() / 1000)),
          type: echo.type,
          body: echo.text?.body ?? media?.caption ?? echo.reaction?.emoji ?? '',
          reactsToWamid: echo.reaction?.message_id ?? null,
        });
      }
    }
  }

  return events;
}

function identityEvent(m: RawMessage, phoneNumberId: string | null): WhatsAppInboundEvent | null {
  const s = m.system;
  if (s?.type === 'user_changed_number' && m.from && s.wa_id)
    return { kind: 'identity', phoneNumberId, wamid: m.id!, change: 'number', previous: m.from, next: s.wa_id };
  const previous = s?.previous_user_id ?? m.from_user_id;
  if (s?.type === 'user_changed_user_id' && previous && s.user_id && previous !== s.user_id)
    return { kind: 'identity', phoneNumberId, wamid: m.id!, change: 'user_id', previous, next: s.user_id };
  return null;
}

function accountEvent(
  field: string,
  value: Record<string, unknown>,
  phoneNumberId: string | null,
  entryId: string | undefined,
): WhatsAppInboundEvent {
  const details: Record<string, string> = {};
  for (const key of ACCOUNT_DETAIL_KEYS) {
    const v = value[key];
    if (v === undefined || v === null) continue;
    details[key] = typeof v === 'string' || typeof v === 'number' ? String(v) : JSON.stringify(v).slice(0, 300);
  }
  const event = typeof value.event === 'string' ? value.event : null;
  return {
    kind: 'account',
    phoneNumberId,
    // Account changes carry no message id: one per field, event and template is enough to tell them apart.
    wamid: `account:${entryId ?? ''}:${field}:${event ?? ''}:${details.message_template_name ?? ''}`,
    field,
    event,
    details,
  };
}

function parseInboundMessage(m: RawMessage): ParsedInboundMessage {
  const replyToWamid = m.context?.id ?? null;
  const base = {
    media: null,
    location: null,
    replyToWamid,
    referral: m.referral,
    platformKind: null,
    forwarded: Boolean(m.context?.forwarded || m.context?.frequently_forwarded),
  } as const;

  switch (m.type) {
    case 'text':
      return { ...base, type: 'text', body: m.text?.body ?? '' };

    case 'image':
    case 'video':
    case 'audio':
    case 'document':
    case 'sticker': {
      const raw = m[m.type];
      const filename =
        m.type === 'document' ? (m.document?.filename ?? null) : null;
      return {
        ...base,
        type: m.type,
        body: raw?.caption ?? '',
        media: raw?.id
          ? { mediaId: raw.id, mimeType: raw.mime_type ?? null, filename }
          : null,
        // A forwarded song or a recording file is not the customer speaking: it is not transcribed as their words.
        platformKind: m.type === 'audio' && m.audio?.voice === false ? 'audio_file' : null,
      };
    }

    case 'location': {
      const loc = m.location;
      const label = [loc?.name, loc?.address].filter(Boolean).join(' — ');
      return {
        ...base,
        type: 'location',
        body: label || `${loc?.latitude ?? '?'}, ${loc?.longitude ?? '?'}`,
        location:
          typeof loc?.latitude === 'number' && typeof loc.longitude === 'number'
            ? {
                latitude: loc.latitude,
                longitude: loc.longitude,
                name: loc.name ?? null,
                address: loc.address ?? null,
              }
            : null,
      };
    }

    case 'contacts':
      return { ...base, type: 'contacts', body: describeContacts(m.contacts) };

    case 'interactive': {
      const i = m.interactive;
      const title = i?.button_reply?.title ?? i?.list_reply?.title ?? '';
      if (!title) return { ...base, type: 'text', body: unsupportedLabel(i?.type ?? 'interactive'), platformKind: i?.type ?? 'interactive' };
      return { ...base, type: 'interactive', body: title };
    }

    // Template quick-reply taps arrive as `button`, not `interactive`. Fold both into
    // our `interactive` enum value (they're both "customer tapped a control you sent").
    case 'button':
      return { ...base, type: 'interactive', body: m.button?.text ?? '' };

    // Reactions have a dedicated enum value; carry the emoji (or empty string if removed)
    // and link back to the reacted-to message.
    case 'reaction':
      return {
        ...base,
        type: 'reaction',
        body: m.reaction?.emoji ?? '',
        replyToWamid: m.reaction?.message_id ?? replyToWamid,
      };

    // An edit, a poll, a view-once photo and the like: kept so staff see something came in, marked so the bot
    // never reads the label as the customer's words.
    case 'unsupported': {
      const kind = m.unsupported?.type ?? 'unknown';
      return { ...base, type: 'text', body: unsupportedLabel(kind), platformKind: kind };
    }

    default: {
      const kind = m.type ?? 'unknown';
      return { ...base, type: 'text', body: unsupportedLabel(kind), platformKind: kind };
    }
  }
}

function describeContacts(contacts: unknown[] | undefined): string {
  if (!contacts?.length) return 'כרטיס איש קשר';
  const cards = contacts
    .map((c) => {
      const card = c as { name?: { formatted_name?: string }; phones?: { phone?: string; wa_id?: string }[] };
      const phones = (card.phones ?? []).map((p) => p.phone ?? p.wa_id).filter(Boolean);
      return [card.name?.formatted_name, ...phones].filter(Boolean).join(' ');
    })
    .filter(Boolean);
  return cards.length ? `כרטיס איש קשר: ${cards.join(', ')}` : 'כרטיס איש קשר';
}

/** What staff read for a message WhatsApp does not let us see. */
const UNSUPPORTED_LABELS: Record<string, string> = {
  edit: '[הלקוח ערך הודעה. וואטסאפ לא מעביר את הנוסח החדש]',
  poll_creation: '[סקר]',
  poll_update: '[הצבעה בסקר]',
  keep_in_chat: '[הלקוח שמר הודעה בצ׳אט]',
  pin: '[הלקוח הצמיד הודעה]',
  group_invite: '[הזמנה לקבוצה]',
  media_placeholder: '[קובץ שעדיין לא נטען]',
  nfm_reply: '[תשובה לטופס]',
};

function unsupportedLabel(type: string): string {
  return UNSUPPORTED_LABELS[type] ?? `[הודעה מסוג ${type} שאינו נתמך]`;
}

// Re-exported so callers get the enum without reaching into ./types directly.
export type { MessageType };
