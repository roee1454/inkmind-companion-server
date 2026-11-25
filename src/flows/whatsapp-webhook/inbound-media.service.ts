import { Injectable, Logger } from '@nestjs/common';
import type { Conversation } from '../../generated/prisma/client.js';
import { ObjectStorage } from '../../platform/storage/object-storage.js';
import type { InboundMedia } from '../../integrations/whatsapp/whatsapp.types.js';
import { ActiveAppointmentService } from '../../domain/appointments/active-appointment.service.js';
import { AppointmentsService } from '../../domain/appointments/appointments.service.js';
import {
  MessagesService,
  messageMediaPath,
} from '../../domain/conversations/messages/messages.service.js';
import { CustomerHealthService } from '../../domain/customers/customer-health.service.js';
import { WhatsAppGateway } from '../../domain/whatsapp/whatsapp.gateway.service.js';
import { extensionFor } from './inbound-media.rules.js';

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
    private readonly customerHealth: CustomerHealthService,
  ) {}

  /** Meta's download link is short-lived, so the file is fetched once and kept. Returns its storage key. */
  async store(wamid: string, media: InboundMedia): Promise<string> {
    const client = this.gateway.client();
    const { url, mimeType } = await client.getMediaUrl(media.mediaId);
    const blob = await client.downloadMedia(url);
    const mime = media.mimeType ?? mimeType ?? 'application/octet-stream';
    const filename = media.filename ?? `${media.mediaId}${extensionFor(mime)}`;
    const key = `messages/${wamid}/${filename}`;
    await this.storage.put(key, Buffer.from(await blob.arrayBuffer()), mime);
    return key;
  }

  /** Files the media under the customer's current appointment: receipt, health declaration or inspiration image. */
  async linkToAppointment(
    messageId: string,
    customerId: string,
    conversation: Conversation,
    category: 'inspiration' | 'verification' | null,
  ): Promise<void> {
    const appointment = await this.active.forBot(customerId).catch(() => null);
    if (!appointment) return;
    const url = messageMediaPath(messageId);
    await this.messages
      .attachToAppointment([messageId], appointment.id)
      .catch(() => null);

    try {
      if (category === 'verification') {
        await this.appointments.attachMedia(appointment.id, 'receipt', url);
      } else if (conversation.state === 'AWAIT_HEALTH_NOTICE') {
        await this.appointments.attachMedia(
          appointment.id,
          'health_declaration',
          url,
        );
        await this.customerHealth.fileSignedPhoto(customerId, url, new Date());
      } else {
        await this.appointments.attachMedia(appointment.id, 'reference', url);
      }
    } catch (error) {
      this.logger.warn(`failed to link media to appointment: ${String(error)}`);
    }
  }
}
