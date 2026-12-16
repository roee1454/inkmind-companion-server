import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../../platform/prisma/prisma.service.js';

/** Who a stream belongs to, and until when its token holds. */
export interface StreamIdentity {
  staffId: string;
  expiresAt: Date;
}

/** The same check as the HTTP guard: a valid access token of an active staff member. */
@Injectable()
export class StreamAuthService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async identify(token: string): Promise<StreamIdentity | null> {
    let payload: { sub?: unknown; exp?: unknown };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      return null;
    }
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number')
      return null;
    const staff = await this.prisma.staff.findUnique({
      where: { id: payload.sub },
      select: { active: true },
    });
    if (!staff?.active) return null;
    return { staffId: payload.sub, expiresAt: new Date(payload.exp * 1000) };
  }

  async stillActive(staffId: string): Promise<boolean> {
    const staff = await this.prisma.staff.findUnique({
      where: { id: staffId },
      select: { active: true },
    });
    return staff?.active ?? false;
  }
}
