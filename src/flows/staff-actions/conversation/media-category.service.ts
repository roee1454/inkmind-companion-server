import { Injectable } from '@nestjs/common';
import { MessagesService, messageMediaPath } from '../../../domain/conversations/messages/messages.service.js';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';

/** Tagging a message's file as inspiration or a receipt. */
@Injectable()
export class MediaCategoryService {
  constructor(
    private readonly active: ActiveAppointmentService,
    private readonly messages: MessagesService,
    private readonly appointments: AppointmentsService,
  ) {}

  /** Tags a message's file as inspiration or a receipt, and files it under the customer's current appointment. */
  async setMediaCategory(messageId: string, category: 'inspiration' | 'verification' | null): Promise<void> {
    const message = await this.messages.setMediaCategory(messageId, category);
    if (!message.mediaKey || !category) return;
    const appointment = await this.active.forStaff(message.conversation.customerId).catch(() => null);
    if (!appointment) return;
    await this.appointments.attachMedia(appointment.id, category === 'verification' ? 'receipt' : 'reference', messageMediaPath(message.id)).catch(() => null);
  }
}
