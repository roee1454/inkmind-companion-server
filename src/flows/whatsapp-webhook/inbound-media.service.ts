import { Injectable, Logger } from '@nestjs/common';
import type { Message } from '../../generated/prisma/client.js';
import { ObjectStorage } from '../../platform/storage/object-storage.js';
import type { InboundMedia } from '../../integrations/whatsapp/whatsapp.types.js';
import { ActiveAppointmentService } from '../../domain/appointments/active-appointment.service.js';
import { AppointmentsService } from '../../domain/appointments/appointments.service.js';
import {
  type MediaColumns,
  MessagesService,
  mediaColumns,
  messageMediaPath,
} from '../../domain/conversations/messages/messages.service.js';
import { mediaFacts, safeFileName } from '../../platform/storage/media-file.rules.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';
import { extensionFor, mediaFilingTarget } from './inbound-media.rules.js';

/** The files customers send: kept in storage, and filed under the appointment they are about. */
@Injectable()
export class InboundMediaService {
  private readonly logger = new Logger(InboundMediaService.name);

  constructor(
    private readonly gateway: WhatsAppGateway,
    private readonly storage: ObjectStorage,
    private readonly active: ActiveAppointmentService,
    private readonly appointments: AppointmentsService,
    private readonly messages: MessagesService,
  ) {}

  /** Meta's download link is short-lived, so the file is fetched once and kept. Returns its key and what the app shows of it. */
  async store(wamid: string, media: InboundMedia): Promise<MediaColumns> {
    const client = this.gateway.client();
    const { url, mimeType } = await client.getMediaUrl(media.mediaId);
    const blob = await client.downloadMedia(url);
    const mime = (media.mimeType ?? mimeType ?? 'application/octet-stream').split(';')[0]!.trim();
    const filename = safeFileName(media.filename, `${media.mediaId}${extensionFor(mime)}`);
    const key = `messages/${wamid}/${filename}`;
    const bytes = Buffer.from(await blob.arrayBuffer());
    await this.storage.put(key, bytes, mime);
    return mediaColumns(key, mediaFacts(bytes, mime, filename));
  }

  /** Files the media under the customer's current appointment, as a receipt or an inspiration image, for staff to see. */
  async linkToAppointment(message: Pick<Message, 'id' | 'type' | 'body' | 'mediaCategory'>, customerId: string): Promise<void> {
    const appointment = await this.active.forBot(customerId).catch(() => null);
    if (!appointment) return;
    const url = messageMediaPath(message.id);
    await this.messages.attachToAppointment([message.id], appointment.id).catch(() => null);
    try {
      await this.appointments.attachMedia(appointment.id, mediaFilingTarget(message.mediaCategory), url);
    } catch (error) {
      this.logger.warn(`failed to link media to appointment: ${String(error)}`);
    }
  }
}
