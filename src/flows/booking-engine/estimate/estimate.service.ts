import { Injectable } from '@nestjs/common';
import { type ArtistEstimate, type BookingRequestDetails, bookingRequestDetailsSchema } from '../../../domain/booking-requests/booking-requests.rules.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { ProjectsService } from '../../../domain/projects/projects.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import type { BookingRequest, Conversation, Project } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService, type Tx } from '../../../platform/prisma/prisma.service.js';
import { type EngineStep, TIMER_FACTS } from '../booking-engine.rules.js';
import { BookingEngineService } from '../booking-engine.service.js';
import { ENGINE_TEMPLATES } from '../reply/template.rules.js';
import { CustomerTeller } from '../reply/teller.service.js';
import { BotCardsService } from '../staff/cards.service.js';
import { aboutTattoo, describedBy, withNewer } from './details.rules.js';
import { ProjectQuote } from './quote.service.js';

/** States of a request that has nothing of the artist's yet: the estimate of the project replaces it. */
const JUST_ASKING: readonly string[] = ['choosing_kind', 'choosing_artist', 'collecting_details'];

/**
 * BC-193: after a consultation staff price the tattoo from its project. The customer is told the estimate, and the bot
 * goes on to find a time, in the same project and with what was paid at the consultation counted in the deposit.
 */
@Injectable()
export class ProjectEstimate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly projects: ProjectsService,
    private readonly requests: BookingRequestsService,
    private readonly engine: BookingEngineService,
    private readonly cards: BotCardsService,
    private readonly teller: CustomerTeller,
    private readonly messenger: CustomerMessenger,
    private readonly quote: ProjectQuote,
  ) {}

  /** Sent again for the same project, the new estimate takes the place of the one before, until the customer picks a time. */
  async send(projectId: string, estimate: ArtistEstimate, staff: AuthUser): Promise<string> {
    const project = await this.projects.loadManaged(projectId, staff);
    if (project.lostAt) throw domainError('project_is_lost');
    if (project.completedAt) throw domainError('project_already_completed');
    if (await this.prisma.appointment.count({ where: { projectId, kind: 'session', status: { in: ['pending', 'confirmed', 'completed'] } } })) throw domainError('project_has_session');
    const conversation = await this.prisma.conversation.findUnique({ where: { customerId: project.customerId } });
    if (!conversation) throw domainError('customer_has_no_conversation');
    if (conversation.control === 'blocked') throw domainError('conversation_blocked');
    await this.assertReaches(conversation);

    const about = await this.consultation(project);
    const open = await this.prisma.bookingRequest.findFirst({ where: { customerId: project.customerId, participant: about.participant, state: { notIn: ['approved', 'cancelled', 'abandoned'] } } });
    // The bot already asked for this very estimate: it is the answer to that card.
    if (open?.projectId === projectId && open.state === 'awaiting_estimate') return this.cards.act('estimate', open.id, { action: 'estimate', estimate }, staff);
    const again = open?.projectId === projectId && open.state === 'choosing_slot';
    if (open && !again && !replaceable(open)) throw domainError('customer_has_open_request');

    const { result: told, steps } = await this.engine.run(async (tx, steps) => {
      const terms = await this.quote.withPaid(tx, projectId, estimate);
      const details = open && !again ? withNewer(about.details, bookingRequestDetailsSchema.parse(open.details ?? {})) : about.details;
      if (open && !again) await this.engine.bookingRequest(tx, steps, open.id, 'cancelled', TIMER_FACTS, 'staff');
      const request = again
        ? await this.requests.reprice(tx, open.id, terms)
        : await this.requests.startNextSession(tx, {
            customerId: project.customerId,
            participant: about.participant,
            conversationId: conversation.id,
            projectId,
            staffId: await this.artistOf(tx, project, about.staffId, staff),
            details,
            estimate: terms,
          });
      const started: EngineStep = { entity: 'booking_requests', id: request.id, event: 'next_session', from: 'choosing_slot', to: 'choosing_slot', effects: ['send_estimate', 'ask_slot'] };
      steps.push(started);
      await this.cards.backToBot(tx, steps, project.customerId, staff.id);
      return started;
    });
    // The request this one replaced is not a news item for the customer.
    await this.teller.tell(steps.filter((s) => s === told || s.entity !== 'booking_requests'), 'staff', project.customerId);
    await this.quote.recordSaid([told]);
    return project.customerId;
  }

  /** Checked before anything is saved: past the 24 hours only an approved template reaches the customer. */
  private async assertReaches(conversation: Conversation): Promise<void> {
    const expires = conversation.whatsappWindowExpiresAt;
    if (!expires || expires > new Date()) return;
    if (!(await this.messenger.hasApprovedTemplate(ENGINE_TEMPLATES.estimate, conversation.language)))
      throw domainError('whatsapp_window_closed', 'עברו 24 שעות מההודעה האחרונה של הלקוח, ותבנית ההערכה עוד לא אושרה במטא. אפשר לשלוח את ההערכה אחרי שהלקוח יכתוב.');
  }

  /** Who the consultation was for and with, and what was said about the tattoo before it. */
  private async consultation(project: Project): Promise<{ participant: string | null; staffId: string | null; details: BookingRequestDetails }> {
    const last = await this.prisma.appointment.findFirst({
      where: { projectId: project.id, kind: 'consultation', status: { not: 'cancelled' } },
      orderBy: { startTime: 'desc' },
      select: { participant: true, staffId: true, tattooDescription: true, bookingRequest: { select: { details: true } } },
    });
    return { participant: last?.participant ?? null, staffId: last?.staffId ?? null, details: aboutTattoo(last?.bookingRequest?.details, last?.tattooDescription || describedBy(project.title)) };
  }

  private async artistOf(tx: Tx, project: Project, consulted: string | null, staff: AuthUser): Promise<string> {
    const wanted = project.primaryStaffId ?? consulted;
    return wanted && (await tx.staff.count({ where: { id: wanted, active: true } })) ? wanted : staff.id;
  }
}

const replaceable = (r: BookingRequest) => JUST_ASKING.includes(r.state) && r.replacesAppointmentId === null;
