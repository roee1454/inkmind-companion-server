import { Global, Module } from '@nestjs/common';
import { FcmClient } from '../../integrations/fcm/fcm.client.js';
import { WebPushClient } from '../../integrations/web-push/web-push.client.js';
import { NotificationAudienceService } from './audience/audience.service.js';
import { DevicesController } from './devices/devices.controller.js';
import { DevicesService } from './devices/devices.service.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { PushService } from './push.service.js';

/** Global: any module can raise a notification. */
@Global()
@Module({
  controllers: [NotificationsController, DevicesController],
  providers: [
    NotificationsService,
    NotificationAudienceService,
    DevicesService,
    PushService,
    WebPushClient,
    FcmClient,
  ],
  exports: [NotificationsService, DevicesService],
})
export class NotificationsModule {}
