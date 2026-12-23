import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { FcmClient, FcmTokenGone } from '../../integrations/fcm/fcm.client.js';
import {
  SubscriptionGone,
  WebPushClient,
  type PushPayload,
} from '../../integrations/web-push/web-push.client.js';

export interface PushResult {
  sent: number;
  failed: number;
  /** Devices with no sender: `apns` (the iOS app registers through FCM) and a platform that is not configured. */
  skipped: number;
}

const NOTHING_SENT: PushResult = { sent: 0, failed: 0, skipped: 0 };

/**
 * Delivers a push to every registered device of the named staff members who are active. A failure never throws:
 * a notification must not fail the action that caused it. Expired Web Push subscriptions and FCM tokens Firebase no
 * longer knows are removed.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly webPush: WebPushClient,
    private readonly fcm: FcmClient,
  ) {}

  async broadcast(
    payload: PushPayload,
    staffIds: readonly string[],
  ): Promise<PushResult> {
    try {
      const devices = await this.prisma.deviceToken.findMany({
        where: { staff: { active: true }, staffId: { in: [...staffIds] } },
      });
      const result = { ...NOTHING_SENT };
      await Promise.all(
        devices.map(async (device) => {
          const send = this.senderFor(device, payload);
          if (!send) {
            result.skipped += 1;
            return;
          }
          try {
            await send();
            result.sent += 1;
          } catch (error) {
            result.failed += 1;
            if (
              error instanceof SubscriptionGone ||
              error instanceof FcmTokenGone
            ) {
              await this.prisma.deviceToken.deleteMany({
                where: { id: device.id },
              });
            } else {
              this.logger.warn(
                `Push to device ${device.id} failed: ${error instanceof Error ? error.message : String(error)}`,
              );
            }
          }
        }),
      );
      return result;
    } catch (error) {
      this.logger.error(
        `Push broadcast failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { ...NOTHING_SENT };
    }
  }

  /** What delivers to this device, or undefined when its platform has no sender here. */
  private senderFor(
    device: {
      platform: string;
      token: string;
      p256dh: string | null;
      authKey: string | null;
    },
    payload: PushPayload,
  ): (() => Promise<void>) | undefined {
    if (device.platform === 'fcm' && this.fcm.isConfigured())
      return () => this.fcm.send(device.token, payload);
    if (
      device.platform === 'web_push' &&
      this.webPush.isConfigured() &&
      device.p256dh &&
      device.authKey
    ) {
      const target = {
        endpoint: device.token,
        p256dh: device.p256dh,
        auth: device.authKey,
      };
      return () => this.webPush.send(target, payload);
    }
    return undefined;
  }
}
