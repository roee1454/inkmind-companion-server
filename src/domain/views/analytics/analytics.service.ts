import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { bookingRequestDetailsSchema } from '../../booking-requests/booking-requests.rules.js';
import { SOURCE_LINK_TEXTS, type LinkSource } from '../../customers/intake/source.rules.js';
import { isSimulatedPhone } from '../../whatsapp/simulated-phone.rules.js';
import { WhatsAppConfig } from '../../whatsapp/whatsapp-config.service.js';
import { WhatsAppGateway } from '../../whatsapp/whatsapp.gateway.service.js';
import type { AnalyticsDto, SourceLinksDto } from './analytics.dto.js';
import { periodRange, summarize, type AnalyticsPeriod } from './analytics.rules.js';
import { readInquiry, type InquiryAppointment, type InquiryRequest } from './inquiry.rules.js';

const DROPPED = ['abandoned', 'cancelled'];

/** BC-103: where inquiries come from and how far they get. Reads only. */
@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly whatsappConfig: WhatsAppConfig,
    private readonly gateway: WhatsAppGateway,
  ) {}

  async inquiries(query: { period: AnalyticsPeriod; includeSimulated: boolean }, now = new Date()): Promise<AnalyticsDto> {
    const { from, to, days } = periodRange(query.period, now);
    const created = await this.prisma.customer.findMany({
      where: { createdAt: { gte: from, lt: to } },
      select: { id: true, phone: true, source: true, createdAt: true },
    });
    const customers = query.includeSimulated ? created : created.filter((c) => !isSimulatedPhone(c.phone));
    const ids = customers.map((c) => c.id);
    const [requestRows, appointmentRows] = await Promise.all([
      this.prisma.bookingRequest.findMany({
        where: { customerId: { in: ids } },
        select: { id: true, customerId: true, state: true, staffId: true, anyArtist: true, details: true, estimate: true, createdAt: true, updatedAt: true },
      }),
      this.prisma.appointment.findMany({
        where: { customerId: { in: ids } },
        select: { customerId: true, status: true, staffId: true, confirmedAt: true, cancelledBy: true, quotedAt: true, priceMin: true, createdAt: true },
      }),
    ]);
    const droppedFrom = await this.droppedFrom(requestRows.filter((r) => DROPPED.includes(r.state)).map((r) => r.id));

    const requests = new Map<string, InquiryRequest[]>();
    for (const r of requestRows) {
      const details = bookingRequestDetailsSchema.safeParse(r.details ?? {});
      const row: InquiryRequest = {
        state: r.state,
        droppedFrom: droppedFrom.get(r.id) ?? null,
        staffId: r.staffId,
        anyArtist: r.anyArtist,
        style: details.success ? (details.data.style ?? null) : null,
        quoted: r.estimate !== null,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
      requests.set(r.customerId, [...(requests.get(r.customerId) ?? []), row]);
    }
    const appointments = new Map<string, InquiryAppointment[]>();
    for (const a of appointmentRows) {
      const row: InquiryAppointment = { status: a.status, staffId: a.staffId, confirmedAt: a.confirmedAt, cancelledBy: a.cancelledBy, quoted: a.quotedAt !== null || a.priceMin !== null, createdAt: a.createdAt };
      appointments.set(a.customerId, [...(appointments.get(a.customerId) ?? []), row]);
    }

    const summary = summarize(
      customers.map((c) => readInquiry({ createdAt: c.createdAt, source: c.source, requests: requests.get(c.id) ?? [], appointments: appointments.get(c.id) ?? [] }, now)),
    );
    const staffIds = summary.artists.flatMap((a) => (a.staffId ? [a.staffId] : []));
    const staff = staffIds.length ? await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }) : [];
    const nameOf = new Map(staff.map((s) => [s.id, s.name]));
    return {
      period: { from: from.toISOString(), to: to.toISOString(), days },
      simulatedExcluded: created.length - customers.length,
      ...summary,
      artists: summary.artists.map((a) => ({ ...a, name: a.staffId ? (nameOf.get(a.staffId) ?? null) : null })),
    };
  }

  /** The state each abandoned or cancelled request was dropped from, by its last such move. */
  private async droppedFrom(requestIds: string[]): Promise<Map<string, string>> {
    if (!requestIds.length) return new Map();
    const moves = await this.prisma.stateTransition.findMany({
      where: { entity: 'booking_requests', entityId: { in: requestIds }, outcome: 'APPLIED', to: { in: DROPPED } },
      orderBy: { createdAt: 'asc' },
      select: { entityId: true, from: true },
    });
    return new Map(moves.flatMap((m) => (m.from ? [[m.entityId, m.from] as const] : [])));
  }

  /** A `wa.me` link per place the studio advertises, each opening WhatsApp with words the source is read back from. */
  async sourceLinks(): Promise<SourceLinksDto> {
    const phone = await this.studioNumber();
    return {
      phone,
      links: (Object.keys(SOURCE_LINK_TEXTS) as LinkSource[]).map((source) => {
        const text = SOURCE_LINK_TEXTS[source];
        return { source, text, url: phone ? `https://wa.me/${phone}?text=${encodeURIComponent(text)}` : null };
      }),
    };
  }

  private async studioNumber(): Promise<string | null> {
    const settings = this.whatsappConfig.settings();
    if (!settings?.phoneNumberId || !settings.accessToken) return null;
    try {
      const info = await this.gateway.client().getPhoneNumberInfo();
      return info.displayPhoneNumber.replace(/\D/g, '') || null;
    } catch {
      // Meta did not answer: the texts are still shown, without a link.
      return null;
    }
  }
}
