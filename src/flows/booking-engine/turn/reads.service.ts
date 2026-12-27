import { Injectable } from '@nestjs/common';
import { bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { isStaffNote } from '../../../domain/conversations/staff-attention/staff-instruction.rules.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { lineText, readableBody } from '../inbound/inbound.rules.js';
import type { ChatLine } from '../interpret/interpretation.rules.js';

const LIVE = ['pending', 'confirmed'] as const;
/** The lines the phraser reads with a message a staff decision caused. */
const HISTORY_LINES = 12;
/** Project stages that wait for a (next) session to be booked (R4). BC-193: after its consultation a project waits for the first. */
const AWAITING_SESSION = ['consultation_done', 'quoted', 'in_progress'] as const;
/** A20: for this many days after the studio cancelled, a customer who does not want another time goes to staff. */
const STUDIO_CANCEL_DAYS = 14;
/** R50: an abandoned request is offered again for this many days. */
const RESUME_DAYS = 30;
/** Pictures sent this recently before a request opened belong to it. */
const LOOSE_IMAGE_HOURS = 24;

/** What a customer turn reads about the customer's past: open projects, abandoned requests, studio cancellations, files. */
@Injectable()
export class TurnReads {
  constructor(private readonly prisma: PrismaService) {}

  /** The customer's project that waits for its next session, with an active artist and nothing booked ahead (R4). */
  openProject(customerId: string, now: Date) {
    return this.prisma.project.findFirst({
      where: {
        customerId,
        stage: { in: [...AWAITING_SESSION] },
        primaryStaff: { active: true },
        appointments: { none: { status: { in: [...LIVE] }, startTime: { gte: now } } },
      },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
  }

  /** B-28: the customer's open requests and who each is for (null: the customer). */
  openRequests(customerId: string): Promise<{ id: string; participant: string | null }[]> {
    return this.prisma.bookingRequest.findMany({ where: { customerId, state: { notIn: ['approved', 'cancelled', 'abandoned'] } }, select: { id: true, participant: true } });
  }

  /** R50: the customer's last request, when it was abandoned within RESUME_DAYS and had choices worth keeping. */
  async abandoned(customerId: string, now: Date): Promise<{ id: string } | null> {
    const last = await this.prisma.bookingRequest.findFirst({ where: { customerId }, orderBy: { createdAt: 'desc' } });
    if (!last || last.state !== 'abandoned' || now.getTime() - last.updatedAt.getTime() > RESUME_DAYS * 86_400_000) return null;
    const details = bookingRequestDetailsSchema.parse(last.details ?? {});
    return last.kind || last.staffId || details.description ? { id: last.id } : null;
  }

  /** A20: the studio cancelled one of the customer's appointments lately. */
  async studioCancelledLately(customerId: string, now: Date): Promise<boolean> {
    const since = new Date(now.getTime() - STUDIO_CANCEL_DAYS * 86_400_000);
    return (await this.prisma.appointment.count({ where: { customerId, status: 'cancelled', cancelledBy: 'studio', updatedAt: { gte: since } } })) > 0;
  }

  /** The storage keys of the files, or the message id while a file is still being downloaded. */
  async mediaKeys(tx: Tx, ids: string[]): Promise<string[]> {
    const rows = await tx.message.findMany({ where: { id: { in: ids } }, select: { id: true, mediaKey: true } });
    return ids.map((id) => rows.find((r) => r.id === id)?.mediaKey ?? `message:${id}`);
  }

  /**
   * Pictures the customer sent lately that no request holds yet: sent before the request opened (the bot only thanked
   * for them), they are inspiration for it all the same.
   */
  async looseImages(tx: Tx, customerId: string, conversationId: string, now: Date, skip: string[]): Promise<string[]> {
    const since = new Date(now.getTime() - LOOSE_IMAGE_HOURS * 3_600_000);
    const [images, requests] = await Promise.all([
      tx.message.findMany({ where: { conversationId, direction: 'inbound', type: 'image', createdAt: { gte: since }, id: { notIn: skip }, OR: [{ mediaCategory: null }, { mediaCategory: { not: 'verification' } }] }, orderBy: { createdAt: 'asc' }, select: { id: true, mediaKey: true } }),
      tx.bookingRequest.findMany({ where: { customerId }, select: { details: true } }),
    ]);
    const held = new Set(requests.flatMap((r) => bookingRequestDetailsSchema.parse(r.details ?? {}).references));
    return images.filter((m) => !held.has(m.mediaKey ?? `message:${m.id}`) && !held.has(m.id)).map((m) => m.mediaKey ?? `message:${m.id}`);
  }

  /** The conversation's last lines as the phraser reads them (BC-084: a staff decision's message is worded knowing them). */
  async history(conversationId: string, take = HISTORY_LINES): Promise<ChatLine[]> {
    const rows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: 'desc' }, { timestamp: 'desc' }],
      take,
      select: { direction: true, type: true, body: true, transcript: true, senderType: true, whatsappMessageId: true, platformKind: true, forwarded: true, timestamp: true },
    });
    return rows
      .filter((m) => !isStaffNote(m.whatsappMessageId))
      .reverse()
      .map((m) => ({ from: m.direction === 'inbound' ? ('customer' as const) : m.senderType === 'ai_bot' ? ('bot' as const) : ('staff' as const), at: m.timestamp, text: lineText({ ...m, body: readableBody(m) }) }))
      .filter((l) => l.text);
  }

  /** The last event that moved the request (a self-move counts), from its history. */
  async lastRequestEvent(tx: Tx, id: string): Promise<string | null> {
    const last = await tx.stateTransition.findFirst({ where: { entity: 'booking_requests', entityId: id, outcome: 'APPLIED' }, orderBy: { createdAt: 'desc' }, select: { event: true } });
    return last?.event ?? null;
  }
}
