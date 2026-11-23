import { Injectable } from '@nestjs/common';
import type { Conversation } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { kindOf } from '../../modules/appointments/appointment.mapper.js';
import { ConversationStateService } from './conversation-state.service.js';
import type { InboundFacts } from './inbound-routing.rules.js';

/** What the routing and reconciliation rules need to know about a conversation's project and state age. */
@Injectable()
export class ConversationFactsLoader {
  constructor(
    private readonly prisma: PrismaService,
    private readonly machine: ConversationStateService,
  ) {}

  async load(
    conversation: Pick<Conversation, 'id' | 'activeProjectId'>,
    hasUpcomingAppointment: boolean,
    now: Date,
  ): Promise<InboundFacts> {
    const projectId = conversation.activeProjectId;
    const [project, lastFinished, enteredAt] = await Promise.all([
      projectId
        ? this.prisma.project.findUnique({ where: { id: projectId } })
        : null,
      projectId
        ? this.prisma.appointment.findFirst({
            where: {
              projectId,
              startTime: { lte: now },
              status: { in: ['completed', 'confirmed'] },
            },
            orderBy: { startTime: 'desc' },
            select: { kind: true, type: true },
          })
        : null,
      this.machine.stateEnteredAt(conversation.id),
    ]);
    return {
      hasUpcomingAppointment,
      activeProject: project
        ? {
            closed: Boolean(project.lostAt || project.completedAt),
            lastFinishedKind: lastFinished ? kindOf(lastFinished) : null,
          }
        : null,
      stateEnteredAt: enteredAt?.toISOString() ?? null,
    };
  }
}
