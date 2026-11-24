import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type { DeleteTarget } from './delete-blockers.rules.js';

export interface FoundTarget {
  /** How the record is named in the dialog and in the deletion log. */
  label: string;
  /** The artist an appointment belongs to; decides whether a non-admin may delete it. */
  staffId: string | null;
  role: string | null;
}

@Injectable()
export class DeleteTargetService {
  constructor(private readonly prisma: PrismaService) {}

  /** Loads the record about to be deleted, with its label; null when it is gone. */
  async find(target: DeleteTarget): Promise<FoundTarget | null> {
    switch (target.collection) {
      case 'customers': {
        const c = await this.prisma.customer.findUnique({
          where: { id: target.id },
        });
        return (
          c && {
            label: c.name || c.phone || 'לקוח ללא שם',
            staffId: null,
            role: null,
          }
        );
      }
      case 'staff': {
        const s = await this.prisma.staff.findUnique({
          where: { id: target.id },
        });
        return (
          s && {
            label: s.name || s.email || 'איש צוות',
            staffId: null,
            role: s.role,
          }
        );
      }
      case 'conversations': {
        const c = await this.prisma.conversation.findUnique({
          where: { id: target.id },
          include: { customer: true },
        });
        return (
          c && {
            label: `שיחה עם ${c.customer.name || c.customer.phone || 'לקוח'}`,
            staffId: null,
            role: null,
          }
        );
      }
      case 'appointments': {
        const a = await this.prisma.appointment.findUnique({
          where: { id: target.id },
          include: { customer: true },
        });
        if (!a) return null;
        const name =
          a.customer.name ||
          a.customer.phone ||
          a.customerNameOverride ||
          'לקוח';
        return {
          label: `תור של ${name} (${a.startTime.toISOString().slice(0, 10)})`,
          staffId: a.staffId,
          role: null,
        };
      }
    }
  }
}
