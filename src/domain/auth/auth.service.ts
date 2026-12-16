import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { hashToken } from '../../platform/common/crypto/token.util.js';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { MailService } from '../../platform/mail/mail.service.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type {
  BootstrapDto,
  CodeRequestedDto,
  InviteAcceptDto,
  InviteVerifyResultDto,
  SessionDto,
  SessionStaffDto,
} from './auth.dto.js';
import { StaffService } from '../staff/staff.service.js';
import { TokenService } from './token.service.js';
import { LoginCodeService } from './login-code/login-code.service.js';
import { LOGIN_CODE_TTL_MS, canSignIn } from './login-code/login-code.rules.js';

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
    private readonly staff: StaffService,
    private readonly tokens: TokenService,
    private readonly codes: LoginCodeService,
    private readonly mail: MailService,
  ) {}

  async needsBootstrap(): Promise<boolean> {
    return (await this.prisma.staff.count()) === 0;
  }

  /** Mails a code to the address that will own the studio. Only possible while no staff exists. */
  async requestBootstrapCode(email: string): Promise<CodeRequestedDto> {
    if (!(await this.needsBootstrap()))
      throw domainError('already_bootstrapped');
    const { code, resendAfterSeconds } = await this.codes.issue(
      email,
      'bootstrap',
    );
    await this.mail.sendLoginCode(email, {
      name: '',
      code,
      validMinutes: LOGIN_CODE_TTL_MS / 60_000,
    });
    return { resendAfterSeconds };
  }

  /** Creates the first account (an owner) once the code proves the address, and signs it in. */
  async bootstrap(dto: BootstrapDto, userAgent?: string): Promise<SessionDto> {
    if (!(await this.needsBootstrap()))
      throw domainError('already_bootstrapped');
    await this.codes.verify(dto.email, 'bootstrap', dto.code);
    const staff = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_ID}::bigint)`;
      if ((await tx.staff.count()) > 0)
        throw domainError('already_bootstrapped');
      return this.staff.createOwner(tx, {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
      });
    });
    return this.session(staff, userAgent);
  }

  /** Answers the same for every address; the code is mailed only to a member who can sign in. */
  async requestCode(email: string): Promise<CodeRequestedDto> {
    const staff = await this.prisma.staff.findUnique({ where: { email } });
    const { code, resendAfterSeconds } = await this.codes.issue(email, 'login');
    if (staff && canSignIn(staff)) {
      await this.mail.sendLoginCode(staff.email, {
        name: staff.name,
        code,
        validMinutes: LOGIN_CODE_TTL_MS / 60_000,
      });
    }
    return { resendAfterSeconds };
  }

  async verifyCode(
    email: string,
    code: string,
    userAgent?: string,
  ): Promise<SessionDto> {
    await this.codes.verify(email, 'login', code);
    const staff = await this.prisma.staff.findUnique({ where: { email } });
    // A code is only ever mailed to a member who can sign in; this catches one deactivated since.
    if (!staff || !canSignIn(staff)) throw domainError('account_inactive');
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
      throw domainError('account_inactive');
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
      throw domainError(`invite_${verdict.reason ?? 'not_found'}` as const);
    }
    // Matching on the hash again makes a concurrent second accept fail instead of overwriting.
    const claimed = await this.staff.claimInvite(hashToken(dto.token), {
      phone: dto.phone,
    });
    if (!claimed) throw domainError('invite_already_accepted');
    const staff = await this.prisma.staff.findUniqueOrThrow({
      where: { id: verdict.staff!.id },
    });
    return this.session(staff, userAgent);
  }

  /** Signs a member in after a credential other than a mailed code proved who they are (a passkey). */
  async signInStaff(staffId: string, userAgent?: string): Promise<SessionDto> {
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
    });
    if (!staff || !canSignIn(staff)) throw domainError('account_inactive');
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
