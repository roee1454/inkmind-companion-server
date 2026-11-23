import { Injectable } from '@nestjs/common';
import type { Appointment, Staff } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

/** A booking that started less than this long ago still counts as "the customer's current appointment". */
export const ACTIVE_APPOINTMENT_GRACE_MS = 3 * 60 * 60 * 1000;

export type ActiveAppointment = Appointment & { staff: Staff | null };

/** Which appointment the bot is talking about with a customer. Ported from `getActiveAppointmentForBot`. */
@Injectable()
export class ActiveAppointmentService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The customer's earliest pending or confirmed appointment that has not ended long ago, or the one
   * named by `appointmentId` when it is theirs and still active. `null` when there is none.
   */
  async forBot(
    customerId: string,
    appointmentId?: string,
    now: Date = new Date(),
  ): Promise<ActiveAppointment | null> {
    const threshold = new Date(now.getTime() - ACTIVE_APPOINTMENT_GRACE_MS);
    const specific = appointmentId?.trim();
    return this.prisma.appointment.findFirst({
      where: {
        customerId,
        status: { in: ['pending', 'confirmed'] },
        startTime: { gte: threshold },
        ...(specific ? { id: specific } : {}),
      },
      orderBy: { startTime: 'asc' },
      include: { staff: true },
    });
  }
}
