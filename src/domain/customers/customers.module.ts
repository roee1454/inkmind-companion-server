import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { CustomerHealthService } from './customer-health.service.js';
import { CustomerIntakeService } from './customer-intake.service.js';
import { CustomerLifecycleService } from './customer-lifecycle.service.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { CustomersController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';

@Module({
  imports: [SettingsModule, ProjectsModule],
  controllers: [CustomersController],
  providers: [
    CustomersService,
    CustomerLifecycleService,
    CustomerHealthService,
    CustomerIntakeService,
  ],
  exports: [
    CustomersService,
    CustomerLifecycleService,
    CustomerHealthService,
    CustomerIntakeService,
  ],
})
export class CustomersModule {}
