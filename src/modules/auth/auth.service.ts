import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import {
  generateToken,
  hashToken,
} from '../../platform/common/crypto/token.util.js';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { AppLinksService } from '../../platform/links/app-links.service.js';
import { MailService } from '../../platform/mail/mail.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type {
  BootstrapDto,
  InviteAcceptDto,
  InviteVerifyResultDto,
  PasswordResetConfirmDto,
  SessionDto,
  SessionStaffDto,
} from './auth.dto.js';
import { PasswordService } from '../../platform/common/crypto/password.service.js';
import { TokenService } from './token.service.js';

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;
/** Serializes bootstrap so two simultaneous requests cannot both create the first owner. */
const BOOTSTRAP_LOCK_ID = 7_305_001;

type StaffRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  role: SessionStaffDto['role'];
};

export const toSessionStaff = (staff: StaffRow): SessionStaffDto => ({
  id: staff.id,
  name: staff.name,
  email: staff.email,
  phone: staff.phone,
  role: staff.role,
  isAdmin: isAdminRole(staff.role),
});

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly mail: MailService,
    private readonly links: AppLinksService,
  ) {}

  async needsBootstrap(): Promise<boolean> {
    return (await this.prisma.staff.count()) === 0;
  }

  /** Creates the first account (an owner) and signs it in. Only possible while no staff exists. */
  async bootstrap(dto: BootstrapDto, userAgent?: string): Promise<SessionDto> {
    const passwordHash = await this.passwords.hash(dto.password);
    const staff = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_ID}::bigint)`;
      if ((await tx.staff.count()) > 0)
        throw domainError(409, 'already_bootstrapped', 'כבר קיים חשבון מנהל.');
      return tx.staff.create({
        data: {
          name: dto.name,
          email: dto.email,
          phone: dto.phone,
          passwordHash,
          role: 'owner',
          active: true,
          emailVerified: true,
        },
      });
    });
    return this.session(staff, userAgent);
  }

  async login(
    email: string,
    password: string,
    userAgent?: string,
  ): Promise<SessionDto> {
    const staff = await this.prisma.staff.findUnique({ where: { email } });
    // Always verify something, so an unknown email costs the same time as a wrong password.
    const check = await this.passwords.verify(
      staff?.passwordHash ?? (await this.passwords.dummyHash()),
      password,
    );
    if (!staff || !check.ok || !staff.active) {
      throw domainError(401, 'invalid_credentials', 'אימייל או סיסמה שגויים.');
    }
    if (check.needsRehash) {
      await this.prisma.staff.update({
        where: { id: staff.id },
        data: { passwordHash: await this.passwords.hash(password) },
      });
    }
    return this.session(staff, userAgent);
  }

  async refresh(refreshToken: string, userAgent?: string): Promise<SessionDto> {
    const { staffId, tokens } = await this.tokens.rotate(
      refreshToken,
      userAgent,
    );
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
    });
    if (!staff?.active) {
      await this.tokens.revokeAllForStaff(staffId);
      throw domainError(401, 'account_inactive', 'החשבון אינו פעיל.');
    }
    return { ...tokens, staff: toSessionStaff(staff) };
  }

  logout(refreshToken: string): Promise<void> {
    return this.tokens.revoke(refreshToken);
  }

  async me(user: AuthUser): Promise<SessionStaffDto> {
    const staff = await this.prisma.staff.findUniqueOrThrow({
      where: { id: user.id },
    });
    return toSessionStaff(staff);
  }

  /** Never reveals whether the email belongs to an account; always resolves. */
  async requestPasswordReset(email: string): Promise<void> {
    const staff = await this.prisma.staff.findUnique({ where: { email } });
    const invitePending =
      staff?.inviteTokenHash != null && staff.inviteAcceptedAt == null;
    if (!staff || !staff.active || invitePending) return;

    const token = generateToken();
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.deleteMany({
        where: { staffId: staff.id, usedAt: null },
      }),
      this.prisma.passwordResetToken.create({
        data: {
          staffId: staff.id,
          tokenHash: hashToken(token),
          expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS),
        },
      }),
    ]);
    await this.mail.sendPasswordReset(staff.email, {
      name: staff.name,
      resetUrl: this.links.passwordReset(token),
    });
  }

  async confirmPasswordReset(dto: PasswordResetConfirmDto): Promise<void> {
    const invalid = () =>
      domainError(
        400,
        'reset_token_invalid',
        'הקישור פג תוקף או שאינו תקין. יש לבקש איפוס סיסמה חדש.',
      );
    const row = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(dto.token) },
    });
    if (!row || row.usedAt || row.expiresAt.getTime() < Date.now())
      throw invalid();

    const passwordHash = await this.passwords.hash(dto.password);
    const spent = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.passwordResetToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1) return false;
      await tx.staff.update({
        where: { id: row.staffId },
        data: { passwordHash },
      });
      return true;
    });
    if (!spent) throw invalid();
    // A reset means the old password may be compromised: end every session.
    await this.tokens.revokeAllForStaff(row.staffId);
  }

  async verifyInvite(token: string): Promise<InviteVerifyResultDto> {
    const staff = await this.prisma.staff.findUnique({
      where: { inviteTokenHash: hashToken(token) },
    });
    if (!staff) return { valid: false, reason: 'not_found' };
    if (staff.inviteAcceptedAt)
      return { valid: false, reason: 'already_accepted' };
    if (
      staff.inviteTokenExpiresAt &&
      staff.inviteTokenExpiresAt.getTime() < Date.now()
    )
      return { valid: false, reason: 'expired' };
    return {
      valid: true,
      staff: {
        id: staff.id,
        name: staff.name,
        email: staff.email,
        role: staff.role,
      },
    };
  }

  async acceptInvite(
    dto: InviteAcceptDto,
    userAgent?: string,
  ): Promise<SessionDto> {
    const verdict = await this.verifyInvite(dto.token);
    if (!verdict.valid) {
      const messages = {
        not_found: 'הזמנה לא נמצאה או שאינה תקינה.',
        already_accepted:
          'הזמנה זו כבר מומשה בעבר. נא להתחבר עם הסיסמה שנקבעה.',
        expired: 'פג תוקף ההזמנה. אנא פנה למנהל הסטודיו לקבלת קישור חדש.',
      } as const;
      const reason = verdict.reason ?? 'not_found';
      throw domainError(
        reason === 'not_found' ? 404 : 410,
        `invite_${reason}`,
        messages[reason],
      );
    }
    const passwordHash = await this.passwords.hash(dto.password);
    // Matching on the hash again makes a concurrent second accept fail instead of overwriting.
    const claimed = await this.prisma.staff.updateMany({
      where: { inviteTokenHash: hashToken(dto.token), inviteAcceptedAt: null },
      data: {
        passwordHash,
        phone: dto.phone,
        inviteAcceptedAt: new Date(),
        inviteTokenHash: null,
        inviteTokenExpiresAt: null,
        emailVerified: true,
      },
    });
    if (claimed.count !== 1)
      throw domainError(
        410,
        'invite_already_accepted',
        'הזמנה זו כבר מומשה בעבר. נא להתחבר עם הסיסמה שנקבעה.',
      );
    const staff = await this.prisma.staff.findUniqueOrThrow({
      where: { id: verdict.staff!.id },
    });
    return this.session(staff, userAgent);
  }

  private async session(
    staff: StaffRow,
    userAgent?: string,
  ): Promise<SessionDto> {
    return {
      ...(await this.tokens.issue(staff.id, userAgent)),
      staff: toSessionStaff(staff),
    };
  }
}
