import { Injectable } from '@nestjs/common';
import type { AppointmentKind } from '../../generated/prisma/enums.js';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { bookingRequestMachine } from './machine/machine.rules.js';

const OPEN = { notIn: [...bookingRequestMachine.final] };

/** The only writer of `booking_requests`. The machine runner moves `state`; this service owns the row. */
@Injectable()
export class BookingRequestsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The customer's open request, if any (at most one, by a partial unique index). */
  openFor(customerId: string, db: Tx | PrismaService = this.prisma) {
    return db.bookingRequest.findFirst({ where: { customerId, state: OPEN } });
  }

  start(input: { customerId: string; conversationId?: string; kind?: AppointmentKind }, db: Tx | PrismaService = this.prisma) {
    return db.bookingRequest.create({ data: input });
  }
}
