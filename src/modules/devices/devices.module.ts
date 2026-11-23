import { Module } from '@nestjs/common';
import { DevicesController } from './devices.controller.js';
import { DevicesService } from './devices.service.js';
import { PushService } from './push.service.js';
import { WebPushClient } from '../../integrations/web-push/web-push.client.js';

@Module({
  controllers: [DevicesController],
  providers: [DevicesService, PushService, WebPushClient],
  exports: [PushService],
})
export class DevicesModule {}
