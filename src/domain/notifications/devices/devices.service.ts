import { Injectable } from '@nestjs/common';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type {
  DeviceDto,
  RegisterDeviceDto,
  TestPushResultDto,
  VapidKeyDto,
} from './devices.dto.js';
import { PushService } from '../push.service.js';
import { WebPushClient } from '../../../integrations/web-push/web-push.client.js';

/** A staff member's devices that receive push notifications. */
@Injectable()
export class DevicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
    private readonly webPush: WebPushClient,
  ) {}

  /** Whether the member gets push on at least one device (a setup step). */
  async hasDevice(staffId: string): Promise<boolean> {
    return (await this.prisma.deviceToken.count({ where: { staffId } })) > 0;
  }

  vapidKey(): VapidKeyDto {
    return { publicKey: this.webPush.publicKey };
  }

  /** Registering a token that already exists moves it to the caller (a phone handed to someone else) and refreshes its keys. */
  async register(dto: RegisterDeviceDto, staffId: string): Promise<DeviceDto> {
    const data = {
      staffId,
      platform: dto.platform,
      p256dh: dto.p256dh ?? null,
      authKey: dto.auth ?? null,
      userAgent: dto.userAgent ?? null,
    };
    const row = await this.prisma.deviceToken.upsert({
      where: { token: dto.token },
      create: { token: dto.token, ...data },
      update: data,
    });
    return { id: row.id };
  }

  /** Members unregister their own devices only. */
  async unregister(id: string, actor: AuthUser): Promise<void> {
    const { count } = await this.prisma.deviceToken.deleteMany({
      where: { id, staffId: actor.id },
    });
    if (count === 0) throw domainError('device_not_found');
  }

  async sendTest(staffId: string): Promise<TestPushResultDto> {
    const result = await this.push.broadcast(
      {
        title: 'התראת בדיקה מ-Inkmind CRM 🎯',
        body: 'התראות Push פעילות במכשיר זה! תקבל עדכונים גם כשהמסך נעול.',
        url: '/notifications',
        tag: 'test-push',
      },
      [staffId],
    );
    return { sent: result.sent };
  }
}
