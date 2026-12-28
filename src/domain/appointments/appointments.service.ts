import {
  withTriggerSent,
  type LifecycleTrigger,
} from '../projects/lifecycle-trigger.rules.js';
import { Injectable } from '@nestjs/common';
import { ProjectsService } from '../projects/projects.service.js';
import { WaitlistService } from '../waitlist/waitlist.service.js';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { toCanonicalE164Phone } from '../../platform/common/phone/phone.js';
import {
  formatStudioDate,
  formatStudioTime,
} from '../../platform/common/time/studio-time.js';
import type { Appointment, Prisma } from '../../generated/prisma/client.js';
import type { GoogleSyncStatus } from '../../generated/prisma/enums.js';
import { EventsService } from '../../platform/events/events.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  buildProjectContext,
  toAppointmentDto,
  type AppointmentRow,
  type ProjectContext,
} from './appointment.mapper.js';
import {
  canChangeAppointmentStatus,
  STATUS_LABELS,
} from './appointment.rules.js';
import { attribution } from '../../platform/history/attribution.js';
import {
  AppointmentWriter,
  type AppointmentChanges,
} from './appointment-writer.service.js';
import { MoveMessenger } from './move-message/move-message.service.js';
import { ArtistChangeService } from './artist-change/artist-change.service.js';
import type {
  AppointmentDto,
  AppointmentsQueryDto,
  CreateAppointmentDto,
  UpdateAppointmentDto,
} from './appointments.dto.js';

const INCLUDE = {
  customer: { include: { conversation: { select: { id: true } } } },
  staff: { select: { name: true } },
} satisfies Prisma.AppointmentInclude;

const notFound = () => domainError('appointment_not_found');

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly writer: AppointmentWriter,
    private readonly events: EventsService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly waitlist: WaitlistService,
    private readonly projects: ProjectsService,
    private readonly artistChange: ArtistChangeService,
    private readonly moveMessage: MoveMessenger,
  ) {}

  /**
   * Files an appointment under another project of the same customer, or a new one: both fixing a
   * misfiled appointment and attaching one to the project whose panel is open. Both projects'
   * stages are re-derived.
   */
  async moveToProject(
    appointmentId: string,
    target: string | 'new',
    actor: AuthUser,
  ): Promise<{ projectId: string }> {
    const appointment = await this.prisma.appointment.findUnique({
      where: { id: appointmentId },
    });
    if (!appointment)
      throw domainError(
        'appointment_not_found',
        'התור כבר לא קיים. רעננו את הדף.',
      );
    await this.projects.loadManaged(appointment.projectId, actor);
    if (target !== 'new') {
      const project = await this.projects.loadManaged(target, actor);
      if (project.customerId !== appointment.customerId)
        throw domainError('project_customer_mismatch');
    }

    const projectId = await this.prisma.$transaction(async (tx) => {
      const destination =
        target === 'new'
          ? await this.projects.create(tx, {
              customerId: appointment.customerId,
              title: (appointment.tattooDescription || 'פרויקט חדש').slice(
                0,
                200,
              ),
              primaryStaffId: appointment.staffId,
            })
          : target;
      await this.writer.update(
        tx,
        appointmentId,
        { projectId: destination },
        attribution('staff', 'moved_to_project'),
      );
      return destination;
    });
    this.events.emit({ type: 'appointment.updated', appointmentId });
    return { projectId };
  }

  /** A file the customer sent, kept on the appointment it is about: a payment receipt or a reference image. */
  async attachMedia(
    appointmentId: string,
    target: 'receipt' | 'reference',
    url: string,
  ): Promise<void> {
    if (target === 'receipt') {
      await this.prisma.appointment.update({
        where: { id: appointmentId },
        data: { paymentReceiptUrl: url },
      });
    } else {
      const row = await this.prisma.appointment.findUniqueOrThrow({
        where: { id: appointmentId },
        select: { referenceImages: true },
      });
      const current = Array.isArray(row.referenceImages)
        ? (row.referenceImages as string[])
        : [];
      if (!current.includes(url))
        await this.prisma.appointment.update({
          where: { id: appointmentId },
          data: { referenceImages: [...current, url] },
        });
    }
  }

  /** Files that turned out not to be inspiration pictures (a payment proof) leave the appointment's reference images. */
  async dropReferences(tx: Prisma.TransactionClient, appointmentId: string, urls: string[]): Promise<void> {
    const row = await tx.appointment.findUniqueOrThrow({ where: { id: appointmentId }, select: { referenceImages: true } });
    const current = Array.isArray(row.referenceImages) ? row.referenceImages.filter((x): x is string => typeof x === 'string') : [];
    if (current.some((u) => urls.includes(u))) await tx.appointment.update({ where: { id: appointmentId }, data: { referenceImages: current.filter((u) => !urls.includes(u)) } });
  }

  /** Staff confirmed the customer's health declaration for the appointment. */
  async markHealthDeclarationSigned(
    appointmentId: string,
    at: Date,
  ): Promise<void> {
    await this.prisma.appointment.update({
      where: { id: appointmentId },
      data: { healthDeclarationSigned: true, healthDeclarationDate: at },
    });
  }

  /** A lifecycle message went out for the appointment: remembered so it never goes out twice. */
  async recordLifecycleSent(
    appointmentId: string,
    trigger: LifecycleTrigger,
    at: Date,
  ): Promise<void> {
    const row = await this.prisma.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
      select: { lifecycleSent: true },
    });
    await this.prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        lifecycleSent: withTriggerSent(
          row.lifecycleSent,
          trigger,
          at.toISOString(),
        ) as Prisma.InputJsonValue,
      },
    });
  }

  /** The declaration the customer filled in, kept on the appointment it is about. */
  recordHealthDeclaration(
    appointmentId: string,
    declaration: {
      signedAt: Date;
      url: string | null;
      answers: Prisma.InputJsonValue;
    },
  ) {
    return this.prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        healthDeclarationSigned: true,
        healthDeclarationDate: declaration.signedAt,
        healthDeclarationUrl: declaration.url,
        healthDeclarationAnswers: declaration.answers,
      },
      include: { staff: true },
    });
  }

  /** A free consultation needs no deposit, so a signed declaration confirms it. */
  async confirmFreeConsultation(appointmentId: string): Promise<Appointment> {
    const { after } = await this.prisma.$transaction((tx) =>
      this.writer.update(
        tx,
        appointmentId,
        { status: 'confirmed', slotConfirmed: true },
        attribution('system', 'health_declaration_free_sketch'),
      ),
    );
    return after;
  }

  /** What the Google sync learned: the event it made (or removed) and whether the push worked. */
  async recordGoogleSync(
    appointmentId: string,
    result: {
      googleSyncStatus: GoogleSyncStatus | null;
      googleEventId?: string | null;
    },
  ): Promise<void> {
    await this.prisma.appointment.update({
      where: { id: appointmentId },
      data: result,
    });
  }

  async list(query: AppointmentsQueryDto): Promise<AppointmentDto[]> {
    const rows = await this.prisma.appointment.findMany({
      where: {
        startTime: {
          gte: query.from ? new Date(query.from) : undefined,
          lt: query.to ? new Date(query.to) : undefined,
        },
        staffId: query.staffId,
        customerId: query.customerId,
        projectId: query.projectId,
      },
      include: INCLUDE,
      orderBy: { startTime: 'desc' },
    });
    const context = await this.contextFor(rows);
    return rows.map((row) => toAppointmentDto(row, context));
  }

  async get(id: string): Promise<AppointmentDto> {
    const row = await this.prisma.appointment.findUnique({
      where: { id },
      include: INCLUDE,
    });
    if (!row) throw notFound();
    return toAppointmentDto(row, await this.contextFor([row]));
  }

  async create(dto: CreateAppointmentDto): Promise<AppointmentDto> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: dto.customerId },
    });
    if (!customer) throw domainError('customer_not_found');
    await this.assertStaffExists(dto.staffId);
    const startTime = new Date(dto.startTime);
    const created = await this.prisma.$transaction((tx) =>
      this.writer.create(
        tx,
        {
          customerId: dto.customerId,
          projectId: dto.projectId ?? null,
          staffId: dto.staffId ?? null,
          startTime,
          durationMinutes: dto.durationMinutes,
          kind: dto.kind,
          status: dto.status,
          tattooDescription: dto.tattooDescription || null,
          priceMin: dto.priceMin ?? null,
          priceMax: dto.priceMax ?? null,
          depositAmount: dto.depositAmount ?? null,
          slotConfirmed: dto.status === 'confirmed',
          notes: dto.notes || null,
          isException: dto.allowException,
          customerNameOverride: dto.leadName || null,
          customerPhoneOverride: dto.leadPhone
            ? toCanonicalE164Phone(dto.leadPhone)
            : null,
          source: 'staff_manual',
        },
        attribution('staff', 'staff_created'),
        { depositPaid: dto.depositPaid },
      ),
    );
    await this.writer.announceChanged(created.id);
    await this.writer.announceConfirmedByStaff(null, created);
    const { timezone } = await this.settings.get();
    await this.notifications.create({
      title: 'נקבע תור חדש',
      message: `נקבע תור עבור ${customer.name || dto.leadName || 'לקוח'} לתאריך ${formatStudioDate(startTime, timezone)} בשעה ${formatStudioTime(startTime, timezone)}`,
      type: 'success',
      link: '/calendar',
      about: { customerId: created.customerId, staffIds: [created.staffId] },
    });
    this.changed(created.id, created.customerId);
    return this.get(created.id);
  }

  async update(
    id: string,
    dto: UpdateAppointmentDto,
    actor: AuthUser,
    /** What the state log records as the reason. */
    reason = 'staff_edit',
  ): Promise<AppointmentDto> {
    const current = await this.prisma.appointment.findUnique({ where: { id } });
    if (!current) throw notFound();
    if (
      !isAdminRole(actor.role) &&
      current.staffId &&
      current.staffId !== actor.id
    )
      throw domainError('forbidden', 'אין הרשאה לעדכן תור של מקעקע אחר.');
    if (dto.status && !canChangeAppointmentStatus(current.status, dto.status))
      throw domainError(
        'status_change_not_allowed',
        `לא ניתן לשנות תור מ"${STATUS_LABELS[current.status]}" ל"${STATUS_LABELS[dto.status]}". תור שהתקיים לא מבוטל (זה החזר כספי), ותור שבוטל לא מסומן כמתקיים — אפשר להחזיר אותו לסטטוס ממתין או מאושר.`,
      );

    if (dto.staffId && dto.staffId !== current.staffId)
      await this.artistChange.assertCanTake(
        {
          status: dto.status ?? current.status,
          startTime: dto.startTime ? new Date(dto.startTime) : current.startTime,
          durationMinutes: dto.durationMinutes ?? current.durationMinutes,
          isException: dto.allowException ?? current.isException,
        },
        dto.staffId,
      );
    const { before, after } = await this.prisma.$transaction((tx) =>
      this.writer.update(
        tx,
        id,
        this.changesOf(dto),
        attribution('staff', reason),
        { depositPaid: dto.depositPaid },
      ),
    );

    if (after.status === 'cancelled' && before.status !== 'cancelled') {
      // The customer's own "move me earlier" request is moot once the booking is cancelled.
      await this.waitlist.cancelWatchingFor(id);
      await this.writer.announceFreed(before);
    } else await this.writer.announceVacated(before, after);
    await this.writer.announceArtistChanged(before, after);
    await this.writer.announceChanged(id);
    await this.writer.announceConfirmedByStaff(before, after);
    if (dto.notifyCustomer !== false)
      await this.moveMessage.afterEdit(before, after);
    const customerName = await this.nameOf(after.customerId);
    await this.notifications.create({
      ...(before.staffId !== after.staffId
        ? await this.artistChange.notice(before, after, customerName)
        : {
            title: 'עדכון תור',
            message:
              dto.status && dto.status !== before.status
                ? `הסטטוס של ${customerName} שונה ל"${STATUS_LABELS[dto.status]}".`
                : `התור של ${customerName} עודכן.`,
          }),
      type: dto.status === 'cancelled' ? 'warning' : 'info',
      link: '/calendar',
      // Moved between artists: the one who gave it up hears of it too.
      about: {
        customerId: after.customerId,
        staffIds: [before.staffId, after.staffId],
      },
    });
    this.changed(id, after.customerId);
    return this.get(id);
  }

  private changesOf(dto: UpdateAppointmentDto): AppointmentChanges {
    return {
      customerId: dto.customerId,
      staffId: dto.staffId,
      startTime: dto.startTime ? new Date(dto.startTime) : undefined,
      durationMinutes: dto.durationMinutes,
      kind: dto.kind,
      status: dto.status,
      // A manual confirmation closes the slot.
      slotConfirmed: dto.status === 'confirmed' ? true : undefined,
      tattooDescription: dto.tattooDescription,
      priceMin: dto.priceMin,
      priceMax: dto.priceMax,
      depositAmount: dto.depositAmount,
      notes: dto.notes,
      isException: dto.allowException,
      customerNameOverride: dto.leadName,
      customerPhoneOverride:
        dto.leadPhone === undefined
          ? undefined
          : dto.leadPhone
            ? toCanonicalE164Phone(dto.leadPhone)
            : null,
      healthDeclarationSigned: dto.healthDeclarationSigned,
      healthDeclarationDate:
        dto.healthDeclarationDate === undefined
          ? undefined
          : dto.healthDeclarationDate
            ? new Date(dto.healthDeclarationDate)
            : null,
      healthDeclarationUrl: dto.healthDeclarationFileUrl,
    };
  }

  private async assertStaffExists(staffId: string | null | undefined) {
    if (!staffId) return;
    const found = await this.prisma.staff.count({ where: { id: staffId } });
    if (found === 0) throw domainError('staff_not_found');
  }

  private async nameOf(customerId: string): Promise<string> {
    const customer = await this.prisma.customer.findUnique({
      where: { id: customerId },
      select: { name: true },
    });
    return customer?.name || 'לקוח';
  }

  private async contextFor(rows: AppointmentRow[]): Promise<ProjectContext> {
    const projectIds = [...new Set(rows.map((r) => r.projectId))];
    if (projectIds.length === 0) return buildProjectContext([], []);
    const [siblings, payments] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { projectId: { in: projectIds } },
        select: {
          id: true,
          projectId: true,
          kind: true,
          status: true,
          startTime: true,
          finalPrice: true,
          chargeWaived: true,
        },
      }),
      this.prisma.payment.findMany({
        where: { projectId: { in: projectIds } },
      }),
    ]);
    return buildProjectContext(siblings, payments);
  }

  private changed(appointmentId: string, customerId: string): void {
    this.events.emit({ type: 'appointment.updated', appointmentId });
    this.events.emit({ type: 'customer.updated', customerId });
  }
}
