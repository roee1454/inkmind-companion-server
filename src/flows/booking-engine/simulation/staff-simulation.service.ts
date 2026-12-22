import { Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { SimulationRuns } from '../../../domain/costs/simulation-runs/simulation-runs.service.js';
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
    private readonly runs: SimulationRuns,
  ) {}

  async cards(phone?: string) {
    const { cards } = await this.cardsService.list();
    if (!phone) return { cards };
    const customer = await this.customer(phone);
    return { cards: cards.filter((c) => c.customerId === customer.id) };
  }

  /** Only a simulated customer's card: a real one is decided in the app, or with the staff tools of an access that has them. */
  async act(kind: CardKind, entityId: string, decision: CardAction, actor: AuthUser) {
    await this.runs.requireOpen();
    const card = (await this.cardsService.list()).cards.find((c) => c.kind === kind && c.entityId === entityId);
    if (!card) throw domainError('bot_card_not_open');
    const customer = await this.prisma.customer.findUniqueOrThrow({ where: { id: card.customerId }, select: { phone: true } });
    if (!isSimulatedPhone(customer.phone ?? '')) throw domainError('invalid_phone', 'רק כרטיס של לקוח סימולציה (+999).');
    const customerId = await this.cardsService.act(kind, entityId, decision, actor);
    return { done: true, recent: (await this.cardsService.recent(customerId)).recent };
  }

  async fileHealthForm(phone: string, flagged: boolean) {
    await this.runs.requireOpen();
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
    return { filed: true, recent: (await this.cardsService.recent(customer.id)).recent };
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
}
