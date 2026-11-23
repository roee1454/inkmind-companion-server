import type { Project } from '../../../generated/prisma/client.js';
import type { PrismaService } from '../../../platform/prisma/prisma.service.js';

/**
 * The existing project a next session or a touch-up joins, found from the facts (never from what the model
 * says): the conversation's active project, or for a touch-up the customer's latest finished piece.
 */
async function activeProject(
  prisma: PrismaService,
  conversationId: string,
): Promise<Project | null> {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    select: { activeProjectId: true },
  });
  return conversation?.activeProjectId
    ? prisma.project.findUnique({ where: { id: conversation.activeProjectId } })
    : null;
}

/** The piece under way, when there is one: the next session belongs to it. */
export async function findNextSessionProject(
  prisma: PrismaService,
  conversationId: string,
): Promise<Project | null> {
  const project = await activeProject(prisma, conversationId);
  return project && project.stage === 'in_progress' ? project : null;
}

/** The piece a touch-up is for: the one under way or just finished, else the latest finished one. */
export async function findTouchUpProject(
  prisma: PrismaService,
  conversationId: string,
  customerId: string,
): Promise<Project | null> {
  const project = await activeProject(prisma, conversationId);
  if (
    project &&
    (project.stage === 'in_progress' || project.stage === 'completed')
  )
    return project;
  return prisma.project.findFirst({
    where: { customerId, stage: 'completed' },
    orderBy: { completedAt: 'desc' },
  });
}

/** Whether the project already had its consultation: the next booking is then the tattoo itself. */
export async function hadConsultation(
  prisma: PrismaService,
  projectId: string,
): Promise<boolean> {
  return (
    (await prisma.appointment.count({
      where: { projectId, kind: 'consultation', status: 'completed' },
    })) > 0
  );
}
