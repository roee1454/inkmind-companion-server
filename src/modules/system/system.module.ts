import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';
import { WellKnownController } from './well-known.controller.js';

@Module({
  controllers: [HealthController, WellKnownController],
  providers: [HealthService],
  exports: [HealthService],
})
export class SystemModule {}
