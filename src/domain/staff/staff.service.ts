import { Injectable } from '@nestjs/common';
import {
  generateToken,
  hashToken,
} from '../../platform/common/crypto/token.util.js';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { AppLinksService } from '../../platform/links/app-links.service.js';
import { EventBus } from '../../platform/events/event-bus.service.js';
import { EventsService } from '../../platform/events/events.service.js';
import { recordDeletion } from '../../platform/history/history.js';
import { MailService } from '../../platform/mail/mail.service.js';
import { validateImageUpload } from '../../platform/storage/image-upload.js';
import { ObjectStorage } from '../../platform/storage/object-storage.js';
import { isUniqueViolation } from '../../platform/prisma/prisma-errors.js';
import {
  PrismaService,
  type Tx,
} from '../../platform/prisma/prisma.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type {
  CreateStaffDto,
  CreateStaffResultDto,
  InviteResultDto,
  StaffDto,
  UpdateStaffDto,
} from './staff.dto.js';
import { normalizeUrl, parseWorkHours } from './staff.rules.js';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type StaffRow = Prisma.StaffGetPayload<object>;
type StaffWithGoogle = StaffRow & {
  googleCredential: { googleAccountPicture: string | null } | null;
};

/** The picture of the member's connected Google account, if any. */
const googlePicture = (row: StaffWithGoogle): string | null =>
  row.googleCredential?.googleAccountPicture ?? null;

export function toStaffDto(row: StaffRow, avatarUrl: string | null): StaffDto {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    active: row.active,
    portfolioUrl: row.portfolioUrl,
    bio: row.bio,
    avatarUrl,
    workHours: parseWorkHours(row.workHours),
    invitePending: row.inviteTokenHash != null && row.inviteAcceptedAt == null,
    inviteExpiresAt:
      row.inviteTokenHash && !row.inviteAcceptedAt
        ? (row.inviteTokenExpiresAt?.toISOString() ?? null)
        : null,
    googleLinked: row.googleSub !== null,
    notificationsEnabled: row.notificationsEnabled,
    notificationLevel: row.notificationLevel,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    private readonly links: AppLinksService,
    private readonly storage: ObjectStorage,
    private readonly events: EventsService,
    private readonly bus: EventBus,
  ) {}

  async list(): Promise<StaffDto[]> {
    const rows = await this.prisma.staff.findMany({
      orderBy: { name: 'asc' },
      include: { googleCredential: { select: { googleAccountPicture: true } } },
    });
    return Promise.all(rows.map((row) => this.dto(row, googlePicture(row))));
  }

  async get(id: string): Promise<StaffDto> {
    const row = await this.prisma.staff.findUnique({ where: { id } });
    if (!row) throw notFound();
    return this.dto(row);
  }

  /** Creates an account and mails an invite; the member gives their phone on accepting. */
  async create(dto: CreateStaffDto): Promise<CreateStaffResultDto> {
    const token = generateToken();
    const row = await this.prisma.staff
      .create({
        data: {
          name: dto.name,
          email: dto.email,
          role: dto.role,
          inviteTokenHash: hashToken(token),
          inviteTokenExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
        },
      })
      .catch(rethrowEmailTaken);
    const inviteUrl = this.links.invite(token);
    const emailSent = await this.mail.sendStaffInvite(row.email, {
      name: row.name,
      inviteUrl,
    });
    this.changed(row.id);
    return { staff: await this.dto(row), inviteUrl, emailSent };
  }

  async update(
    id: string,
    dto: UpdateStaffDto,
    actor: AuthUser,
  ): Promise<StaffDto> {
    const admin = isAdminRole(actor.role);
    if (!admin && actor.id !== id)
      throw domainError('forbidden', 'אין הרשאה לעדכן פרטי איש צוות אחר.');
    if (!admin && (dto.role !== undefined || dto.active !== undefined)) {
      throw domainError('forbidden', 'רק מנהלים יכולים לשנות תפקיד או סטטוס.');
    }

    const row = await this.prisma.$transaction(async (tx) => {
      const current = await tx.staff.findUnique({ where: { id } });
      if (!current) throw notFound();
      const nextRole = dto.role ?? current.role;
      const nextActive = dto.active ?? current.active;
      if (
        current.role === 'owner' &&
        current.active &&
        (nextRole !== 'owner' || !nextActive)
      ) {
        await assertAnotherActiveOwner(tx, id);
      }
      return tx.staff.update({
        where: { id },
        data: {
          name: dto.name,
          phone: dto.phone,
          role: dto.role,
          active: dto.active,
          portfolioUrl:
            dto.portfolioUrl === undefined
              ? undefined
              : normalizeUrl(dto.portfolioUrl),
          bio: dto.bio === undefined ? undefined : dto.bio || null,
          workHours: dto.workHours,
          notificationsEnabled: dto.notificationsEnabled,
          notificationLevel: dto.notificationLevel,
        },
      });
    });
    if (dto.active === false)
      await this.bus.publish('staff.deactivated', { staffId: id });
    this.changed(id);
    // What reaches the member changed: an open app refetches its list and its unread count.
    if (dto.notificationLevel !== undefined)
      this.events.emit({ type: 'notification.changed' });
    return this.dto(row);
  }

  /** New invite link for a member who has not accepted yet. After acceptance the member signs in with a code. */
  async resendInvite(id: string): Promise<InviteResultDto> {
    const current = await this.prisma.staff.findUnique({ where: { id } });
    if (!current) throw notFound();
    if (current.inviteAcceptedAt || !current.inviteTokenHash) {
      throw domainError('invite_not_pending');
    }
    const token = generateToken();
    await this.prisma.staff.update({
      where: { id },
      data: {
        inviteTokenHash: hashToken(token),
        inviteTokenExpiresAt: new Date(Date.now() + INVITE_TTL_MS),
      },
    });
    const inviteUrl = this.links.invite(token);
    return {
      inviteUrl,
      emailSent: await this.mail.sendStaffInvite(current.email, {
        name: current.name,
        inviteUrl,
      }),
    };
  }

  /** Admins may set anyone's picture; members their own. The previous file is removed once the new one is saved. */
  async setAvatar(
    id: string,
    file: { buffer: Buffer } | undefined,
    actor: AuthUser,
  ): Promise<StaffDto> {
    this.assertCanEditAvatar(id, actor);
    const image = await validateImageUpload(file, 'avatars');
    const before = await this.prisma.staff.findUnique({ where: { id } });
    if (!before) throw notFound();
    await this.storage.put(image.key, image.buffer, image.contentType);
    const row = await this.prisma.staff.update({
      where: { id },
      data: { avatarKey: image.key },
    });
    if (before.avatarKey && before.avatarKey !== image.key)
      await this.storage.delete(before.avatarKey).catch(() => undefined);
    this.changed(id);
    return this.dto(row);
  }

  async removeAvatar(id: string, actor: AuthUser): Promise<StaffDto> {
    this.assertCanEditAvatar(id, actor);
    const before = await this.prisma.staff.findUnique({ where: { id } });
    if (!before) throw notFound();
    const row = await this.prisma.staff.update({
      where: { id },
      data: { avatarKey: null },
    });
    if (before.avatarKey)
      await this.storage.delete(before.avatarKey).catch(() => undefined);
    this.changed(id);
    return this.dto(row);
  }

  async remove(id: string, actor: AuthUser): Promise<void> {
    const removedAvatar = await this.prisma.$transaction(async (tx) => {
      const current = await tx.staff.findUnique({ where: { id } });
      if (!current) throw notFound();
      if (current.role === 'owner' && current.active)
        await assertAnotherActiveOwner(tx, id);
      await recordDeletion(tx, {
        targetCollection: 'staff',
        targetId: id,
        label: current.name,
        actorId: actor.id,
      });
      await tx.staff.delete({ where: { id } });
      return current.avatarKey;
    });
    if (removedAvatar)
      await this.storage.delete(removedAvatar).catch(() => undefined);
    this.events.emit({ type: 'staff.updated', staffId: id });
  }

  /** The first account, created inside the caller's transaction that holds the bootstrap lock. */
  createOwner(
    tx: Tx,
    input: {
      name: string;
      email: string;
      phone: string | null;
      googleSub?: string;
    },
  ) {
    return tx.staff.create({
      data: { ...input, role: 'owner', active: true, emailVerified: true },
    });
  }

  /**
   * Pins a member's Google account at their first Google sign-in; a pending invite counts as accepted. False when
   * the member got another Google account in the meantime, so two sign-ins at once cannot both pin.
   */
  async linkGoogleAccount(
    staffId: string,
    googleSub: string,
  ): Promise<boolean> {
    const row = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { inviteTokenHash: true, inviteAcceptedAt: true },
    });
    if (!row) return false;
    const invitePending =
      row.inviteTokenHash !== null && row.inviteAcceptedAt === null;
    const linked = await this.prisma.staff.updateMany({
      where: { id: staffId, googleSub: null },
      data: {
        googleSub,
        emailVerified: true,
        ...(invitePending && {
          inviteAcceptedAt: new Date(),
          inviteTokenHash: null,
          inviteTokenExpiresAt: null,
        }),
      },
    });
    if (linked.count === 1) this.changed(staffId);
    return linked.count === 1;
  }

  /** Admins: frees the member's pinned Google account, so the next Google sign-in with their address pins a new one. */
  async unlinkGoogleAccount(id: string): Promise<StaffDto> {
    const found = await this.prisma.staff.updateMany({
      where: { id },
      data: { googleSub: null },
    });
    if (found.count === 0) throw notFound();
    const row = await this.prisma.staff.findUniqueOrThrow({ where: { id } });
    this.changed(id);
    return this.dto(row);
  }

  /** Accepts an invite. False when it was already accepted, so two concurrent accepts cannot both win. */
  async claimInvite(
    inviteTokenHash: string,
    input: { phone: string },
  ): Promise<boolean> {
    const claimed = await this.prisma.staff.updateMany({
      where: { inviteTokenHash, inviteAcceptedAt: null },
      data: {
        ...input,
        inviteAcceptedAt: new Date(),
        inviteTokenHash: null,
        inviteTokenExpiresAt: null,
        emailVerified: true,
      },
    });
    return claimed.count === 1;
  }

  private changed(staffId: string): void {
    this.events.emit({ type: 'staff.updated', staffId });
  }

  private assertCanEditAvatar(id: string, actor: AuthUser): void {
    if (!isAdminRole(actor.role) && actor.id !== id)
      throw domainError('forbidden', 'אין הרשאה לעדכן תמונה של איש צוות אחר.');
  }

  /** Google picture first; an uploaded file (no screen uploads one any more) only when Google is not connected. */
  private async dto(row: StaffRow, google?: string | null): Promise<StaffDto> {
    const picture =
      google === undefined
        ? (
            await this.prisma.googleCredential.findUnique({
              where: { staffId: row.id },
              select: { googleAccountPicture: true },
            })
          )?.googleAccountPicture
        : google;
    return toStaffDto(
      row,
      picture ??
        (row.avatarKey ? await this.storage.signedUrl(row.avatarKey) : null),
    );
  }
}

const notFound = () => domainError('staff_not_found', 'איש צוות לא נמצא.');

const rethrowEmailTaken = (error: unknown): never => {
  throw isUniqueViolation(error) ? domainError('email_taken') : error;
};

/**
 * The studio must always keep an active owner. The owner rows are locked first, so two admins
 * demoting the last two owners at the same moment cannot both pass the check.
 */
async function assertAnotherActiveOwner(
  tx: Prisma.TransactionClient,
  leavingId: string,
): Promise<void> {
  const owners = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "staff" WHERE role = 'owner' AND active = true FOR UPDATE`;
  if (!owners.some((o) => o.id !== leavingId)) {
    throw domainError('last_owner');
  }
}
