import { Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { workWindowSchema } from '../../../domain/staff/staff.dto.js';
import { StaffService } from '../../../domain/staff/staff.service.js';
import { CustomerHealthService } from '../../../domain/customers/health/health.service.js';
import { isSimulatedPhone } from '../../../domain/whatsapp/simulated-phone.rules.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { EventBus } from '../../../platform/events/event-bus.service.js';
import { BotCardsService } from '../staff/cards.service.js';
import type { CardAction, CardKind } from '../staff/cards.rules.js';

/** The staff side of a simulated booking (see `StaffSimulationTools`). */
@Injectable()
export class StaffSimulation {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cardsService: BotCardsService,
    private readonly bus: EventBus,
    private readonly staff: StaffService,
    private readonly health: CustomerHealthService,
  ) {}

  async cards(phone?: string) {
    const { cards } = await this.cardsService.list();
    if (!phone) return { cards };
    const customer = await this.customer(phone);
    return { cards: cards.filter((c) => c.customerId === customer.id) };
  }

  async act(kind: CardKind, entityId: string, decision: CardAction, actor: AuthUser) {
    await this.cardsService.act(kind, entityId, decision, actor);
    const card = (await this.cardsService.list()).cards.find((c) => c.entityId === entityId);
    const customerId = card?.customerId ?? (await this.customerOf(kind, entityId));
    return { done: true, recent: customerId ? await this.recent(customerId) : [] };
  }

  async fileHealthForm(phone: string, flagged: boolean) {
    const customer = await this.customer(phone);
    const signedAt = new Date();
    // B-96: filed on the customer like the real webhook does, so a clean form signs them.
    await this.health.file({
      customerId: customer.id,
      name: customer.name ?? '',
      phone: customer.phone ?? phone,
      notes: '',
      email: null,
      allergies: null,
      formUrl: null,
      submittedAt: signedAt,
      answers: { simulated: true },
      source: null,
      flagged,
    });
    await this.bus.publish('health-form.filed', { customerId: customer.id, token: null, flagged, signedAt, answers: { simulated: true } });
    return { filed: true, recent: await this.recent(customer.id) };
  }

  async addArtist(input: { name: string; workHours: z.infer<typeof workWindowSchema>[]; portfolioUrl?: string }, actor: AuthUser) {
    const slug = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const { staff } = await this.staff.create({ name: input.name, email: `artist-${slug}@simulated.example.com`, role: 'staff' });
    return this.staff.update(staff.id, { workHours: input.workHours, ...(input.portfolioUrl ? { portfolioUrl: input.portfolioUrl } : {}) }, actor);
  }

  /** The studio's first owner: who staff actions over HTTP are done as. */
  async owner(): Promise<AuthUser> {
    const o = await this.prisma.staff.findFirst({ where: { role: 'owner', active: true }, orderBy: { createdAt: 'asc' } });
    if (!o) throw domainError('unauthorized');
    return { id: o.id, role: o.role, name: o.name, email: o.email };
  }

  private async customer(raw: string) {
    if (!isSimulatedPhone(raw)) throw domainError('invalid_phone', 'המספר חייב להיות מספר סימולציה: +999 ואחריו 6 עד 10 ספרות.');
    const phone = raw.trim().startsWith('+') ? raw.trim() : `+${raw.trim()}`;
    const customer = await this.prisma.customer.findUnique({ where: { phone } });
    if (!customer) throw domainError('customer_not_found');
    return customer;
  }

  /** The customer a card was about, once it is decided and off the list. */
  private async customerOf(kind: CardKind, id: string): Promise<string | null> {
    if (kind === 'estimate' || kind === 'approval') return (await this.prisma.bookingRequest.findUnique({ where: { id } }))?.customerId ?? null;
    if (kind === 'health_form') return (await this.prisma.healthForm.findUnique({ where: { id } }))?.customerId ?? null;
    return (await this.prisma.deposit.findUnique({ where: { id }, include: { appointment: true } }))?.appointment?.customerId ?? null;
  }

  private async recent(customerId: string) {
    const conversation = await this.prisma.conversation.findUnique({ where: { customerId } });
    if (!conversation) return [];
    const rows = await this.prisma.message.findMany({ where: { conversationId: conversation.id }, orderBy: { timestamp: 'desc' }, take: 6 });
    return rows.reverse().map((m) => ({ from: m.senderType ?? m.direction, body: m.body, at: m.timestamp.toISOString() }));
  }
}
