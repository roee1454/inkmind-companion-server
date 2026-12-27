import { Injectable } from '@nestjs/common';
import { type BookingEstimate, bookingEstimateSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { ProjectCredit } from '../../../domain/projects/ledger/project-credit.service.js';
import { ProjectsService } from '../../../domain/projects/projects.service.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import type { EngineStep } from '../booking-engine.rules.js';

/** BC-193: an estimate for a project that already exists counts what was paid in it, and is the project's quote once it was said. */
@Injectable()
export class ProjectQuote {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly credit: ProjectCredit,
  ) {}

  /** The artist's estimate with the part of its deposit the customer already paid. */
  async withPaid(tx: Tx, projectId: string | null, estimate: BookingEstimate): Promise<BookingEstimate> {
    const paid = projectId ? Math.min(await this.credit.beforeFirstSession(tx, projectId), estimate.deposit) : 0;
    const { depositPaid: _, ...terms } = estimate;
    return paid ? { ...terms, depositPaid: paid } : terms;
  }

  /** After the customer was told: the project has a quote, and stands at "quoted" until a session is booked. */
  async recordSaid(steps: readonly EngineStep[]): Promise<void> {
    const step = steps.find((s) => s.entity === 'booking_requests' && s.effects.includes('send_estimate'));
    const request = step && (await this.prisma.bookingRequest.findUnique({ where: { id: step.id }, select: { projectId: true, estimate: true } }));
    if (!request?.projectId || request.estimate === null) return;
    const { priceMin, priceMax, sessions } = bookingEstimateSchema.parse(request.estimate);
    if (priceMin === null || priceMax === null) return;
    await this.projects.recordQuote(request.projectId, { min: priceMin, max: priceMax, estimatedSessions: sessions });
  }
}
