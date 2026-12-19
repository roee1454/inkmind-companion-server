import { Injectable } from '@nestjs/common';
import { domainError } from '../../platform/common/errors/domain-error.js';
import { hashToken } from '../../platform/common/crypto/token.util.js';
import {
  isAdminRole,
  type AuthUser,
} from '../../platform/common/auth/auth-user.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import type {
  InviteAcceptDto,
  InviteVerifyResultDto,
  SessionDto,
  SessionStaffDto,
} from './auth.dto.js';
import { StaffService } from '../staff/staff.service.js';
import { TokenService } from './token.service.js';
import { canSignIn } from './can-sign-in.rules.js';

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
  ) {}

  async needsBootstrap(): Promise<boolean> {
    return (await this.prisma.staff.count()) === 0;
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

  /** Signs a member in after a credential proved who they are (a passkey). */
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
