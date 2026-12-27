import { randomUUID } from 'node:crypto';
import type { WhatsAppClient } from '../../integrations/whatsapp/whatsapp.client.js';
import {
  SIMULATED_ID_PREFIX,
  isSimulatedId,
  isSimulatedPhone,
} from './simulated-phone.rules.js';

/** A 1×1 PNG: what a simulated customer's "photo" downloads as. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
  'base64',
);

const fakeSend = () =>
  Promise.resolve({ wamid: `${SIMULATED_ID_PREFIX}out.${randomUUID()}` });

/**
 * The client with its sends to simulated numbers (and calls about simulated messages) answered locally:
 * the rest of the system sends and stores as usual, but nothing reaches Meta. Anything else passes through.
 */
export function skipSimulatedSends(client: WhatsAppClient): WhatsAppClient {
  return {
    ...client,
    sendText: (p) => (isSimulatedPhone(p.to) ? fakeSend() : client.sendText(p)),
    sendTemplate: (p) =>
      isSimulatedPhone(p.to) ? fakeSend() : client.sendTemplate(p),
    sendMedia: (p) =>
      isSimulatedPhone(p.to) ? fakeSend() : client.sendMedia(p),
    sendLocation: (p) =>
      isSimulatedPhone(p.to) ? fakeSend() : client.sendLocation(p),
    sendReaction: (p) =>
      isSimulatedPhone(p.to) ? fakeSend() : client.sendReaction(p),
    sendCarousel: (p) =>
      isSimulatedPhone(p.to) ? fakeSend() : client.sendCarousel(p),
    sendInteractiveList: (p) =>
      isSimulatedPhone(p.to) ? fakeSend() : client.sendInteractiveList(p),
    sendInteractiveButtons: (p) =>
      isSimulatedPhone(p.to) ? fakeSend() : client.sendInteractiveButtons(p),
    markRead: (wamid) =>
      isSimulatedId(wamid) ? Promise.resolve() : client.markRead(wamid),
    sendTypingIndicator: (wamid) =>
      isSimulatedId(wamid)
        ? Promise.resolve()
        : client.sendTypingIndicator(wamid),
    getMediaUrl: (mediaId) =>
      isSimulatedId(mediaId)
        ? Promise.resolve({ url: mediaId, mimeType: 'image/png' })
        : client.getMediaUrl(mediaId),
    downloadMedia: (url) =>
      isSimulatedId(url)
        ? Promise.resolve(new Blob([PIXEL], { type: 'image/png' }))
        : client.downloadMedia(url),
  };
}
