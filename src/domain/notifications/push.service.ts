import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import {
  SubscriptionGone,
  WebPushClient,
  type PushPayload,
} from '../../integrations/web-push/web-push.client.js';

export interface PushResult {
  sent: number;
  failed: number;
  /** Devices whose platform has no sender yet (APNs and FCM arrive with the native apps). */
  skipped: number;
}

const NOTHING_SENT: PushResult = { sent: 0, failed: 0, skipped: 0 };

/**
 * Delivers a push to every registered device of one staff member, or of all. A failure never throws:
 * a notification must not fail the action that caused it. Expired Web Push subscriptions are removed.
 */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly webPush: WebPushClient,
  ) {}

  async broadcast(payload: PushPayload, staffId?: string): Promise<PushResult> {
    try {
      const devices = await this.prisma.deviceToken.findMany({
        where: staffId ? { staffId } : {},
      });
      const result = { ...NOTHING_SENT };
      await Promise.all(
        devices.map(async (device) => {
          if (device.platform !== 'web_push') {
            result.skipped += 1;
            return;
          }
          if (
            !this.webPush.isConfigured() ||
            !device.p256dh ||
            !device.authKey
          ) {
            result.skipped += 1;
            return;
          }
          try {
            await this.webPush.send(
              {
                endpoint: device.token,
                p256dh: device.p256dh,
                auth: device.authKey,
              },
              payload,
            );
            result.sent += 1;
          } catch (error) {
            result.failed += 1;
            if (error instanceof SubscriptionGone) {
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
}
