import { toYmd } from '../../common/time/date-utils.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';

export interface PastCustomerAppointmentsInfo {
  isReturning: boolean;
  totalPastAppointments: number;
  lastAppointmentDate: string | null;
  lastStaffName: string | null;
  lastTattooDescription: string | null;
}

/** What the bot knows of a returning customer's earlier work: finished appointments, or confirmed ones whose time has passed. */
export async function pastCustomerInfo(
  prisma: PrismaService,
  customerId: string,
): Promise<PastCustomerAppointmentsInfo> {
  const past = await prisma.appointment
    .findMany({
      where: {
        customerId,
        OR: [
          { status: 'completed' },
          { status: 'confirmed', startTime: { lt: new Date() } },
        ],
      },
      orderBy: { startTime: 'desc' },
      take: 10,
      include: { staff: true },
    })
    .catch(() => []);
  const latest = past[0];
  if (!latest) {
    return {
      isReturning: false,
      totalPastAppointments: 0,
      lastAppointmentDate: null,
      lastStaffName: null,
      lastTattooDescription: null,
    };
  }
  return {
    isReturning: true,
    totalPastAppointments: past.length,
    lastAppointmentDate: toYmd(latest.startTime),
    lastStaffName: latest.staff?.name || null,
    lastTattooDescription: latest.tattooDescription || null,
  };
}
