import { Injectable } from '@nestjs/common';
import { type BookingEstimate, bookingEstimateSchema, bookingRequestDetailsSchema } from '../../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../../domain/booking-requests/booking-requests.service.js';
import { ProjectPolicyService } from '../../../../domain/settings/project-policy/project-policy.service.js';
import type { Tx } from '../../../../platform/prisma/prisma.service.js';
import type { Project } from '../../../../generated/prisma/client.js';
import type { EngineStep } from '../../booking-engine.rules.js';
import { aboutTattoo, describedBy } from '../../estimate/details.rules.js';
import { ProjectQuote } from '../../estimate/quote.service.js';

/**
 * R4: the next session of an open project, with its artist and the terms of its last session, so it starts at the slot.
 * BC-174: when the last session has no length or deposit on record, the artist is asked for them first.
 */
@Injectable()
export class NextSession {
  constructor(
    private readonly requests: BookingRequestsService,
    private readonly policy: ProjectPolicyService,
    private readonly quote: ProjectQuote,
  ) {}

  async start(tx: Tx, steps: EngineStep[], projectId: string, ctx: { customerId: string; conversationId: string }): Promise<string | null> {
    const project = await tx.project.findUnique({ where: { id: projectId } });
    if (!project?.primaryStaffId) return null;
    const last = await tx.appointment.findFirst({
      where: { projectId, kind: 'session', status: { notIn: ['cancelled', 'no_show'] } },
      orderBy: { startTime: 'desc' },
      select: { durationMinutes: true, depositAmount: true, tattooDescription: true, deposit: { select: { amount: true } }, bookingRequest: { select: { estimate: true } } },
    });
    // BC-193: the first session, after the consultation: the estimate staff already sent for it, else the artist is asked with what is known.
    if (!last) return this.first(tx, steps, project, project.primaryStaffId, ctx);
    const about = { customerId: ctx.customerId, conversationId: ctx.conversationId, projectId, staffId: project.primaryStaffId };
    const estimated = last.bookingRequest?.estimate ? bookingEstimateSchema.parse(last.bookingRequest.estimate) : null;
    const { depositPerSession } = await this.policy.resolved();
    const deposit = depositPerSession === 'not_required' ? 0 : estimated?.depositPaid ? estimated.deposit : (last.deposit?.amount ?? last.depositAmount ?? estimated?.deposit ?? null);
    if (!last.durationMinutes || deposit === null) {
      const description = last.tattooDescription ?? project.title;
      const request = await this.requests.startAwaitingEstimate(tx, { ...about, details: bookingRequestDetailsSchema.parse(description ? { description } : {}) });
      steps.push({ entity: 'booking_requests', id: request.id, event: 'next_session', from: 'awaiting_estimate', to: 'awaiting_estimate', effects: ['open_estimate_card', 'tell_sent_to_artist'] });
      return request.id;
    }
    const estimate: BookingEstimate = { ...quoteOf(project), durationMinutes: last.durationMinutes, deposit, sessions: project.estimatedSessions ?? 1 };
    const request = await this.requests.startNextSession(tx, { ...about, estimate });
    steps.push({ entity: 'booking_requests', id: request.id, event: 'next_session', from: 'choosing_slot', to: 'choosing_slot', effects: ['ask_slot'] });
    return request.id;
  }

  private async first(tx: Tx, steps: EngineStep[], project: Project, staffId: string, ctx: { customerId: string; conversationId: string }): Promise<string> {
    const about = { customerId: ctx.customerId, conversationId: ctx.conversationId, projectId: project.id, staffId };
    const before = await tx.bookingRequest.findMany({ where: { OR: [{ projectId: project.id }, { appointment: { projectId: project.id } }] }, orderBy: { createdAt: 'desc' }, select: { kind: true, estimate: true, details: true } });
    const quoted = before.find((r) => r.kind === 'session' && r.estimate !== null);
    const details = aboutTattoo((quoted ?? before[0])?.details, describedBy(project.title));
    if (quoted) {
      const request = await this.requests.startNextSession(tx, { ...about, details, estimate: await this.quote.withPaid(tx, project.id, bookingEstimateSchema.parse(quoted.estimate)) });
      steps.push({ entity: 'booking_requests', id: request.id, event: 'next_session', from: 'choosing_slot', to: 'choosing_slot', effects: ['ask_slot'] });
      return request.id;
    }
    const request = await this.requests.startAwaitingEstimate(tx, { ...about, details });
    steps.push({ entity: 'booking_requests', id: request.id, event: 'next_session', from: 'awaiting_estimate', to: 'awaiting_estimate', effects: ['open_estimate_card', 'tell_sent_to_artist'] });
    return request.id;
  }
}

/** The project's quote; a project with none has no price, never zero. */
function quoteOf(project: { quoteMin: number | null; quoteMax: number | null }): Pick<BookingEstimate, 'priceMin' | 'priceMax'> {
  const priceMin = project.quoteMin ?? project.quoteMax;
  return { priceMin, priceMax: priceMin === null ? null : Math.max(project.quoteMax ?? 0, priceMin) };
}
