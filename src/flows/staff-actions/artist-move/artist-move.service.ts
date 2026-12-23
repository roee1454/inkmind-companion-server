import { HttpException, Injectable, Logger } from '@nestjs/common';
import { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { ArtistChangeService } from '../../../domain/appointments/artist-change/artist-change.service.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { ProjectReadService } from '../../../domain/projects/project-read.service.js';
import { ProjectsService } from '../../../domain/projects/projects.service.js';
import { CustomerMessenger } from '../../../domain/whatsapp/customer-messenger.service.js';
import type { Appointment } from '../../../generated/prisma/client.js';
import { isAdminRole, type AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { EventsService } from '../../../platform/events/events.service.js';
import { attribution } from '../../../platform/history/attribution.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { AppointmentMovedToArtistDto, CustomerTold, MoveAppointmentToArtistDto, MoveProjectToArtistDto, ProjectMovedToArtistDto } from './artist-move.dto.js';
import { appointmentMovedText, conflictsText, type MoveLanguage, projectMovedNotice, projectMovedText } from './artist-move.rules.js';

const isWindowClosed = (error: unknown) =>
  error instanceof HttpException && (error.getResponse() as { code?: string }).code === 'whatsapp_window_closed';

/**
 * BC-131: staff hand an appointment, or a whole project, to another artist. The appointment's own rules (the
 * artist's calendar, Google, the log) are the appointments module's; here the project follows, the bot's open
 * requests follow, and the customer is told when staff ask for it.
 */
@Injectable()
export class ArtistMoveService {
  private readonly logger = new Logger(ArtistMoveService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly appointments: AppointmentsService,
    private readonly writer: AppointmentWriter,
    private readonly artistChange: ArtistChangeService,
    private readonly projects: ProjectsService,
    private readonly projectRead: ProjectReadService,
    private readonly requests: BookingRequestsService,
    private readonly notifications: NotificationsService,
    private readonly messenger: CustomerMessenger,
    private readonly events: EventsService,
  ) {}

  async moveAppointment(id: string, dto: MoveAppointmentToArtistDto, actor: AuthUser): Promise<AppointmentMovedToArtistDto> {
    const current = await this.prisma.appointment.findUnique({ where: { id } });
    if (!current) throw domainError('appointment_not_found');
    if (current.staffId === dto.staffId) throw domainError('artist_unchanged');
    // Refused before anything moves: an artist may hand over a project only when it is theirs.
    const project = dto.moveProject ? await this.projects.loadManaged(current.projectId, actor) : null;

    const appointment = await this.appointments.update(
      id,
      { staffId: dto.staffId, startTime: dto.startTime, ...(dto.allowException ? { allowException: true } : {}) },
      actor,
      'moved_to_artist',
    );
    const projectMoved = project !== null && project.primaryStaffId !== dto.staffId;
    if (project && projectMoved) {
      await this.prisma.$transaction((tx) => this.projects.assignArtist(tx, project.id, dto.staffId));
      await this.requests.followArtist({ projectId: project.id }, project.primaryStaffId, dto.staffId);
      this.events.emit({ type: 'customer.updated', customerId: project.customerId });
    }

    const start = new Date(appointment.startTime);
    const customerTold = dto.notifyCustomer
      ? await this.tell(current.customerId, (language, name) =>
          appointmentMovedText({ language, name, artistName: appointment.staffName ?? '', start, timeChanged: start.getTime() !== current.startTime.getTime() }),
        )
      : 'not_asked';
    return { appointment, projectMoved, customerTold };
  }

  async moveProject(id: string, dto: MoveProjectToArtistDto, actor: AuthUser): Promise<ProjectMovedToArtistDto> {
    const project = await this.projects.loadManaged(id, actor);
    if (project.primaryStaffId === dto.staffId) throw domainError('artist_unchanged', 'זה כבר המקעקע של הפרויקט.');
    const artist = await this.artistChange.artist(dto.staffId);
    const now = new Date();
    const moving = dto.moveAppointments
      ? (
          await this.prisma.appointment.findMany({
            where: { projectId: id, status: { in: ['pending', 'confirmed'] }, startTime: { gt: now }, OR: [{ staffId: null }, { staffId: { not: dto.staffId } }] },
            orderBy: { startTime: 'asc' },
          })
        ).filter((a) => isAdminRole(actor.role) || !a.staffId || a.staffId === actor.id)
      : [];

    const conflicts: { id: string; start: Date; reason: string }[] = [];
    for (const a of moving) {
      const reason = await this.artistChange.conflict(a, artist, now);
      if (reason) conflicts.push({ id: a.id, start: a.startTime, reason });
    }
    if (conflicts.length && !dto.allowException) throw domainError('artist_not_available', `${conflictsText(conflicts, now)} אפשר להעביר בכל זאת כחריגה.`);

    const moved = await this.prisma.$transaction(async (tx) => {
      await this.projects.assignArtist(tx, id, dto.staffId);
      const pairs: { before: Appointment; after: Appointment }[] = [];
      for (const a of moving)
        pairs.push(
          await this.writer.update(tx, a.id, { staffId: dto.staffId, ...(conflicts.some((c) => c.id === a.id) ? { isException: true } : {}) }, attribution('staff', 'project_moved_to_artist')),
        );
      return pairs;
    });
    for (const { before, after } of moved) {
      await this.writer.announceVacated(before, after);
      await this.writer.announceArtistChanged(before, after);
      await this.writer.announceChanged(after.id);
      this.events.emit({ type: 'appointment.updated', appointmentId: after.id });
    }
    await this.requests.followArtist({ projectId: id }, project.primaryStaffId, dto.staffId);
    this.events.emit({ type: 'customer.updated', customerId: project.customerId });

    const [customer, previous] = await Promise.all([
      this.prisma.customer.findUnique({ where: { id: project.customerId }, select: { name: true } }),
      project.primaryStaffId ? this.prisma.staff.findUnique({ where: { id: project.primaryStaffId }, select: { name: true } }) : null,
    ]);
    await this.notifications.create({
      ...projectMovedNotice({ title: project.title ?? '', customerName: customer?.name || 'לקוח', from: previous?.name ?? null, to: artist.name, appointments: moved.length }),
      type: 'info',
      link: `/projects/${id}`,
      // The artist who gave it up hears of it too.
      about: { customerId: project.customerId, staffIds: [project.primaryStaffId, dto.staffId] },
    });

    const next = moved[0]?.after.startTime ?? null;
    const customerTold = dto.notifyCustomer ? await this.tell(project.customerId, (language, name) => projectMovedText({ language, name, artistName: artist.name, next })) : 'not_asked';
    return { project: await this.projectRead.details(id, actor), movedAppointmentIds: moved.map((m) => m.after.id), customerTold };
  }

  /**
   * The move already happened, so nothing here fails it: the answer says whether the customer heard, and staff
   * write to them themselves when they did not.
   */
  private async tell(customerId: string, text: (language: MoveLanguage, name: string | null) => string): Promise<CustomerTold> {
    const conversation = await this.prisma.conversation.findUnique({ where: { customerId }, include: { customer: true } });
    if (!conversation) return 'no_conversation';
    if (conversation.control === 'blocked') return 'blocked';
    const expires = conversation.whatsappWindowExpiresAt;
    if (expires && expires < new Date()) return 'window_closed';
    try {
      await this.messenger.sendText(conversation, text(conversation.language, conversation.customer.name || null), { senderType: 'ai_bot' });
      return 'sent';
    } catch (error) {
      if (isWindowClosed(error)) return 'window_closed';
      this.logger.warn(`conv=${conversation.id} the customer was not told of the artist move: ${String(error)}`);
      return 'failed';
    }
  }
}
