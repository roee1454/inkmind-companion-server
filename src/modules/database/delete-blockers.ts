import { ACTIVE_APPOINTMENT_STATUSES } from '../../common/domain/appointment-status.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { DeleteBlocker, DeleteImpactItem } from './database.dto.js';

export type Db = Prisma.TransactionClient | PrismaService;

export type DeleteCollection =
  'customers' | 'staff' | 'appointments' | 'conversations';

export interface DeleteTarget {
  collection: DeleteCollection;
  id: string;
}

/** The customer's upcoming pending or confirmed appointments: they must be cancelled first. */
export async function activeAppointments(
  db: Db,
  customerId: string,
  now: Date,
) {
  const rows = await db.appointment.findMany({
    where: {
      customerId,
      startTime: { gt: now },
      status: { in: ACTIVE_APPOINTMENT_STATUSES },
    },
    orderBy: { startTime: 'asc' },
    include: { staff: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    startTime: r.startTime.toISOString(),
    status: r.status,
    staffName: r.staff?.name ?? null,
  }));
}

/** The explicit rules that stop a delete (mirrors the rules enforced again inside the delete). */
export async function findBlockers(
  db: Db,
  actor: AuthUser,
  target: DeleteTarget,
  role: string | null,
  now: Date,
): Promise<DeleteBlocker[]> {
  if (target.collection === 'customers') {
    const appointments = await activeAppointments(db, target.id, now);
    return appointments.length > 0
      ? [{ code: 'active_appointments', appointments }]
      : [];
  }
  if (target.collection === 'staff') {
    if (actor.id === target.id) return [{ code: 'self_delete' }];
    if (role === 'owner') {
      const others = await db.staff.count({
        where: { role: 'owner', active: true, id: { not: target.id } },
      });
      if (others === 0) return [{ code: 'last_owner' }];
    }
  }
  return [];
}

/** A foreign key that refuses the delete is a blocker too. */
export const restrictedBlockers = (
  items: DeleteImpactItem[],
): DeleteBlocker[] =>
  items
    .filter((item) => item.policy === 'restrict')
    .map((item) => ({
      code: 'restricted_relation' as const,
      collection: item.collection,
      count: item.count,
    }));
