import { Module } from '@nestjs/common';
import { DevicesController } from './devices.controller.js';
import { DevicesService } from './devices.service.js';
import { PushService } from './push.service.js';
import { WebPushSender } from './web-push.sender.js';

@Module({
  controllers: [DevicesController],
  providers: [DevicesService, PushService, WebPushSender],
  exports: [PushService],
})
export class DevicesModule {}
