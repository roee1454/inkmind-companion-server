import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ActiveAppointmentService } from '../../../domain/appointments/active-appointment.service.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { ProjectsService } from '../../../domain/projects/projects.service.js';
import type { ProjectPolicy } from '../../../domain/settings/project-policy/project-policy.rules.js';
import { ProjectPolicyService } from '../../../domain/settings/project-policy/project-policy.service.js';
import { SettingsService } from '../../../domain/settings/settings.service.js';
import { staffDigestDue, staleProjectLost } from '../lifecycle.rules.js';
import { effect, type LifecycleRunOptions } from '../lifecycle-run.rules.js';

const DAY_MS = 24 * 60 * 60 * 1000;
export const STAFF_DIGEST_TITLE = 'סשנים שממתינים לסגירה';

/** The lifecycle clean-up of the funnel: a project that stopped moving is lost, and staff get a daily list of sessions waiting to be closed. */
@Injectable()
export class LifecycleCleanupService {
  private readonly logger = new Logger(LifecycleCleanupService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly active: ActiveAppointmentService,
    private readonly projects: ProjectsService,
    private readonly policy: ProjectPolicyService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  /**
   * A project that stopped moving is lost for lack of response, so the funnel knows why customers did
   * not go on. A customer still talking to the bot about a booking request is not lost; the conversation
   * itself is left alone (the bot's control decides who answers it).
   */
  async stalledProjects(
    now: Date,
    options: LifecycleRunOptions,
    policy?: ProjectPolicy,
  ): Promise<number> {
    const { inquiryLostAfterDays, consultationLostAfterDays } =
      policy ?? (await this.policy.resolved());
    const projects = await this.prisma.project.findMany({
      where: {
        stage: { in: ['inquiry', 'quoted', 'consultation_done'] },
        lostAt: null,
      },
    });
    let count = 0;
    for (const project of projects) {
      const conversation = await this.prisma.conversation.findUnique({
        where: { customerId: project.customerId },
      });
      const [watching, openRequests] = await Promise.all([
        this.prisma.waitlistEntry.count({ where: { customerId: project.customerId, status: 'watching' } }),
        this.prisma.bookingRequest.count({ where: { customerId: project.customerId, state: { notIn: ['approved', 'cancelled', 'abandoned'] } } }),
      ]);
      if (openRequests > 0) continue;
      const lost = staleProjectLost({
        stage: project.stage,
        stageChangedAt: project.stageChangedAt?.toISOString() ?? null,
        lastMessageAt: conversation?.lastMessageAt?.toISOString() ?? null,
        inquiryLostAfterDays,
        consultationLostAfterDays,
        // A lost project cannot keep appointments, so any booking counts.
        hasUpcoming: await this.active.hasBooked(project.customerId),
        onWaitlist: watching > 0,
        now,
      });
      if (!lost) continue;

      await effect(
        options,
        {
          kind: 'mark_project_lost',
          projectId: project.id,
          reason: 'no_response',
        },
        () =>
          this.projects
            .markLostForNoResponse(project.id, now)
            .catch((e: unknown) =>
              this.logger.error(
                `marking project ${project.id} lost failed: ${String(e)}`,
              ),
            ),
      );
      count++;
    }
    return count;
  }

  /**
   * Once a day, one notification with every session still waiting to be closed a day after it
   * started, so income is not lost because someone forgot.
   */
  async staffDigest(now: Date, options: LifecycleRunOptions): Promise<number> {
    const last = await this.prisma.notification.findFirst({
      where: { title: STAFF_DIGEST_TITLE },
      orderBy: { createdAt: 'desc' },
    });
    const { timezone } = await this.settings.get();
    if (!staffDigestDue(now, last?.createdAt.toISOString() ?? null, timezone))
      return 0;

    const unclosed = (
      await this.prisma.appointment.findMany({
        where: {
          status: 'confirmed',
          startTime: { lte: new Date(now.getTime() - DAY_MS) },
        },
        orderBy: { startTime: 'asc' },
        include: { customer: true },
      })
    ).filter((a) => a.kind !== 'consultation');
    if (unclosed.length === 0) return 0;

    const lines = unclosed
      .slice(0, 10)
      .map(
        (a) =>
          `• ${a.customer.name || 'לקוח'} (${a.startTime.toLocaleDateString('he-IL', { timeZone: timezone })})`,
      );
    const more = unclosed.length > 10 ? `\nועוד ${unclosed.length - 10}.` : '';
    await effect(
      options,
      { kind: 'staff_digest', count: unclosed.length },
      () =>
        this.notifications.create({
          title: STAFF_DIGEST_TITLE,
          message: `${unclosed.length} סשנים הסתיימו ועדיין לא נסגרו עם מחיר סופי:\n${lines.join('\n')}${more}`,
          type: 'warning',
          link: '/calendar',
          about: { staffIds: unclosed.map((a) => a.staffId) },
        }),
    );
    return 1;
  }
}
