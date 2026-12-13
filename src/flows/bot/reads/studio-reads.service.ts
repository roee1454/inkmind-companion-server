import { Injectable } from '@nestjs/common';
import type { Faq, Project, Staff } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';

/** What the bot reads about the studio and the customer's work: artists, FAQs and projects. */
@Injectable()
export class BotStudioReads {
  constructor(private readonly prisma: PrismaService) {}

  activeArtists(): Promise<Staff[]> {
    return this.prisma.staff.findMany({
      where: { active: true },
      orderBy: { name: 'asc' },
    });
  }

  staff(id: string): Promise<Staff | null> {
    return this.prisma.staff.findUnique({ where: { id } });
  }

  /** The words come from model output over raw customer text: they are query parameters, never text in a filter. */
  faqsMatching(words: string[], take: number): Promise<Faq[]> {
    return this.prisma.faq.findMany({
      where: {
        OR: words.flatMap((w) => [
          { question: { contains: w, mode: 'insensitive' as const } },
          { answer: { contains: w, mode: 'insensitive' as const } },
        ]),
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  /** All FAQs in a fixed order (oldest first), for the cached prompt prefix. */
  allFaqs(take: number): Promise<Faq[]> {
    return this.prisma.faq.findMany({
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  recentFaqs(take: number): Promise<Faq[]> {
    return this.prisma.faq.findMany({ orderBy: { createdAt: 'desc' }, take });
  }

  project(id: string): Promise<Project | null> {
    return this.prisma.project.findUnique({ where: { id } });
  }

  /**
   * The existing project a next session or a touch-up joins, found from the facts (never from what the
   * model says): the conversation's active project, or for a touch-up the customer's latest finished piece.
   */
  private async activeProject(conversationId: string): Promise<Project | null> {
    const conversation = await this.prisma.conversation.findUnique({
      where: { id: conversationId },
      select: { activeProjectId: true },
    });
    return conversation?.activeProjectId
      ? this.project(conversation.activeProjectId)
      : null;
  }

  /** The piece under way, when there is one: the next session belongs to it. */
  async nextSessionProject(conversationId: string): Promise<Project | null> {
    const project = await this.activeProject(conversationId);
    return project && project.stage === 'in_progress' ? project : null;
  }

  /** The piece a touch-up is for: the one under way or just finished, else the latest finished one. */
  async touchUpProject(
    conversationId: string,
    customerId: string,
  ): Promise<Project | null> {
    const project = await this.activeProject(conversationId);
    if (
      project &&
      (project.stage === 'in_progress' || project.stage === 'completed')
    )
      return project;
    return this.prisma.project.findFirst({
      where: { customerId, stage: 'completed' },
      orderBy: { completedAt: 'desc' },
    });
  }

  /** Whether the project already had its consultation: the next booking is then the tattoo itself. */
  async hadConsultation(projectId: string): Promise<boolean> {
    return (
      (await this.prisma.appointment.count({
        where: { projectId, kind: 'consultation', status: 'completed' },
      })) > 0
    );
  }
}
