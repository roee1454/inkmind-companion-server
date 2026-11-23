import { Injectable, Logger } from '@nestjs/common';
import type { Conversation } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ObjectStorage } from '../../infra/storage/object-storage.js';
import type { InboundMedia } from '../../integrations/whatsapp/whatsapp.types.js';
import { ActiveAppointmentService } from '../appointments/active-appointment.service.js';
import { messageMediaPath } from '../conversations/message-media.controller.js';
import { WhatsAppGateway } from '../whatsapp/whatsapp.gateway.js';
import { extensionFor } from './inbound-media.rules.js';

/** A customer's file: kept in our storage (Meta's download link is short-lived) and filed under their current appointment. */
@Injectable()
export class InboundMediaService {
  private readonly logger = new Logger(InboundMediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gateway: WhatsAppGateway,
    private readonly storage: ObjectStorage,
    private readonly activeAppointments: ActiveAppointmentService,
  ) {}

  /** The storage key of the file, or the reason it could not be kept: the message is stored either way. */
  async store(
    wamid: string,
    media: InboundMedia | null | undefined,
  ): Promise<{ mediaKey: string | null; errorDetail?: string }> {
    if (!media) return { mediaKey: null };
    try {
      const client = this.gateway.client();
      const { url, mimeType } = await client.getMediaUrl(media.mediaId);
      const blob = await client.downloadMedia(url);
      const mime = media.mimeType ?? mimeType ?? 'application/octet-stream';
      const filename =
        media.filename ?? `${media.mediaId}${extensionFor(mime)}`;
      const key = `messages/${wamid}/${filename}`;
      await this.storage.put(key, Buffer.from(await blob.arrayBuffer()), mime);
      return { mediaKey: key };
    } catch (error) {
      return {
        mediaKey: null,
        errorDetail: `Media download failed: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /** Files the media under the customer's current appointment: receipt, health declaration or inspiration image. */
  async link(
    messageId: string,
    customerId: string,
    conversation: Conversation,
    category: 'inspiration' | 'verification' | null,
  ): Promise<void> {
    const appointment = await this.activeAppointments.forBot(customerId);
    if (!appointment) return;
    const url = messageMediaPath(messageId);
    await this.prisma.message.update({
      where: { id: messageId },
      data: { appointmentId: appointment.id },
    });

    if (category === 'verification') {
      await this.prisma.appointment.update({
        where: { id: appointment.id },
        data: { paymentReceiptUrl: url },
      });
    } else if (conversation.state === 'AWAIT_HEALTH_NOTICE') {
      await this.prisma.customer.update({
        where: { id: customerId },
        data: {
          healthDeclarationUrl: url,
          healthDeclarationSigned: true,
          healthDeclarationDate: new Date(),
        },
      });
    } else {
      const current = Array.isArray(appointment.referenceImages)
        ? (appointment.referenceImages as string[])
        : [];
      if (!current.includes(url))
        await this.prisma.appointment.update({
          where: { id: appointment.id },
          data: { referenceImages: [...current, url] },
        });
    }
  }
}
