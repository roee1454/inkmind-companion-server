import { Module } from '@nestjs/common';
import { DevToolsController } from './dev-tools.controller.js';
import { DevToolsService } from './dev-tools.service.js';

/** Reset buttons for the development deployment: wipe conversations, customers, appointments, projects or payments. */
@Module({
  controllers: [DevToolsController],
  providers: [DevToolsService],
})
export class DevToolsModule {}
