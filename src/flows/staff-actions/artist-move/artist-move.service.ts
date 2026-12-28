import { Injectable } from '@nestjs/common';
import { AppointmentWriter } from '../../../domain/appointments/appointment-writer.service.js';
import { AppointmentsService } from '../../../domain/appointments/appointments.service.js';
import { ArtistChangeService } from '../../../domain/appointments/artist-change/artist-change.service.js';
import type { CustomerTold } from '../../../domain/appointments/move-message/move-message.rules.js';
import { MoveMessenger } from '../../../domain/appointments/move-message/move-message.service.js';
import { BookingRequestsService } from '../../../domain/booking-requests/booking-requests.service.js';
import { NotificationsService } from '../../../domain/notifications/notifications.service.js';
import { ProjectReadService } from '../../../domain/projects/project-read.service.js';
import { ProjectsService } from '../../../domain/projects/projects.service.js';
import type { Appointment } from '../../../generated/prisma/client.js';
import { isAdminRole, type AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { EventsService } from '../../../platform/events/events.service.js';
import { attribution } from '../../../platform/history/attribution.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { AppointmentMovedToArtistDto, MoveAppointmentToArtistDto, MoveProjectToArtistDto, ProjectMovedToArtistDto } from './artist-move.dto.js';
import { conflictsText, projectMovedNotice, projectMovedText } from './artist-move.rules.js';

/**
 * BC-131: staff hand an appointment, or a whole project, to another artist. The appointment's own rules (the
 * artist's calendar, Google, the log) are the appointments module's; here the project follows, the bot's open
 * requests follow, and the customer is told unless staff turned that off.
 */
@Injectable()
export class ArtistMoveService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly appointments: AppointmentsService,
    private readonly writer: AppointmentWriter,
    private readonly artistChange: ArtistChangeService,
    private readonly projects: ProjectsService,
    private readonly projectRead: ProjectReadService,
    private readonly requests: BookingRequestsService,
    private readonly notifications: NotificationsService,
    private readonly moveMessage: MoveMessenger,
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
      // The customer is told below, once the project went along, so the answer can say whether they heard.
      { staffId: dto.staffId, startTime: dto.startTime, notifyCustomer: false, ...(dto.allowException ? { allowException: true } : {}) },
      actor,
      'moved_to_artist',
    );
    const projectMoved = project !== null && project.primaryStaffId !== dto.staffId;
    if (project && projectMoved) {
      await this.prisma.$transaction((tx) => this.projects.assignArtist(tx, project.id, dto.staffId));
      await this.requests.followArtist({ projectId: project.id }, project.primaryStaffId, dto.staffId);
      this.events.emit({ type: 'customer.updated', customerId: project.customerId });
    }

    const customerTold = dto.notifyCustomer ? await this.moveMessage.afterEdit(current, await this.prisma.appointment.findUniqueOrThrow({ where: { id } })) : 'not_asked';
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

    const customerTold = dto.notifyCustomer ? await this.tellOfProject(project.customerId, artist.name, moved) : 'not_asked';
    return { project: await this.projectRead.details(id, actor), movedAppointmentIds: moved.map((m) => m.after.id), customerTold };
  }

  /** One message for the whole project: about its nearest appointment that changed hands, else about the project itself, which has no template. */
  private async tellOfProject(customerId: string, artistName: string, moved: readonly { before: Appointment; after: Appointment }[]): Promise<CustomerTold> {
    const nearest = moved.find((m) => m.before.staffId !== null);
    if (nearest) return this.moveMessage.afterEdit(nearest.before, nearest.after);
    const next = moved[0]?.after.startTime ?? null;
    return this.moveMessage.tell(customerId, (c) => ({ text: projectMovedText({ language: c.language, name: c.customer.name || null, artistName, next }), template: null }));
  }
}
