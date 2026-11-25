import { Injectable } from '@nestjs/common';
import { ConversationsService } from '../../conversations/conversations.service.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';

/** Title until the customer describes the piece; replaced by the first hold's description. */
export const INQUIRY_TITLE = 'פנייה חדשה';

/**
 * A project exists from the moment a customer says they want to book, not only once a slot is held,
 * otherwise everyone who asked and never booked is invisible in the funnel. The conversation points at it
 * through `activeProjectId`; the hold the bot creates later joins it.
 */
@Injectable()
export class InquiryProjectService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationsService,
  ) {}

  /**
   * The project the bot is booking for.
   * - `continue`: keep the open active project (e.g. the tattoo after a consultation), else start one.
   * - `new`: the customer asked for a new booking, so a fresh project, unless the active one is an empty
   *   inquiry that never got an appointment (reused, so repeated "I want to book" does not pile up empties).
   */
  async ensure(
    conversationId: string,
    customerId: string,
    mode: 'continue' | 'new',
  ): Promise<string> {
    const conversation = await this.prisma.conversation.findUniqueOrThrow({
      where: { id: conversationId },
    });
    const active = conversation.activeProjectId
      ? await this.prisma.project.findUnique({
          where: { id: conversation.activeProjectId },
        })
      : null;
    const open =
      active && !active.lostAt && !active.completedAt ? active : null;
    if (
      open &&
      (mode === 'continue' ||
        (await this.prisma.appointment.count({
          where: { projectId: open.id },
        })) === 0)
    ) {
      return open.id;
    }
    const project = await this.prisma.project.create({
      data: {
        customerId,
        title: INQUIRY_TITLE,
        primaryStaffId: conversation.assignedStaffId,
        stageChangedAt: new Date(),
      },
    });
    await this.conversations.setActiveProject(conversationId, project.id);
    return project.id;
  }

  /** Gives an inquiry project its real title once the customer described the piece. */
  async title(projectId: string, description: string): Promise<void> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
    });
    if (!project || project.title !== INQUIRY_TITLE) return;
    const title = description.trim().slice(0, 200);
    if (title)
      await this.prisma.project.update({
        where: { id: projectId },
        data: { title },
      });
  }
}
