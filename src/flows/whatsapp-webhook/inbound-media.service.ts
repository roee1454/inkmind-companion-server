import { Injectable, Logger } from '@nestjs/common';
import type { Conversation, Message } from '../../generated/prisma/client.js';
import { ObjectStorage } from '../../platform/storage/object-storage.js';
import type { InboundMedia } from '../../integrations/whatsapp/whatsapp.types.js';
import { ActiveAppointmentService } from '../../domain/appointments/active-appointment.service.js';
import { AppointmentsService } from '../../domain/appointments/appointments.service.js';
import {
  MessagesService,
  messageMediaPath,
} from '../../domain/conversations/messages/messages.service.js';
import { conversationLink } from '../../domain/notifications/notifications.rules.js';
import { NotificationsService } from '../../domain/notifications/notifications.service.js';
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
    private readonly notifications: NotificationsService,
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

  /**
   * Files the media under the customer's current appointment: receipt, health declaration or
   * inspiration image. A file that may be the signed health declaration waits for staff to confirm it.
   */
  async linkToAppointment(
    message: Pick<Message, 'id' | 'type' | 'body' | 'mediaCategory'>,
    customerId: string,
    conversation: Conversation,
  ): Promise<void> {
    const appointment = await this.active.forBot(customerId).catch(() => null);
    if (!appointment) return;
    const url = messageMediaPath(message.id);
    await this.messages
      .attachToAppointment([message.id], appointment.id)
      .catch(() => null);

    const target = mediaFilingTarget({
      type: message.type,
      state: conversation.state,
      category: message.mediaCategory,
      caption: message.body,
    });
    try {
      await this.appointments.attachMedia(appointment.id, target, url);
    } catch (error) {
      this.logger.warn(`failed to link media to appointment: ${String(error)}`);
    }
    if (target === 'health_declaration')
      await this.notifications
        .create({
          title: 'התקבל קובץ בשלב הצהרת הבריאות',
          message:
            'הלקוח שלח קובץ בזמן שהשיחה ממתינה להצהרת בריאות. ההצהרה לא סומנה כחתומה: אם זו הצהרה חתומה, יש לבדוק אותה ולאשר בשיחה.',
          type: 'warning',
          link: conversationLink(conversation.id),
        })
        .catch(() => null);
  }
}
