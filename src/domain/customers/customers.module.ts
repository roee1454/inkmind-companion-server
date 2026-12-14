import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { CustomerHealthService } from './health/health.service.js';
import { HealthFormService } from './health/form.service.js';
import { CustomerIntakeService } from './intake/intake.service.js';
import { CustomerLifecycleService } from './lifecycle/lifecycle.service.js';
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
    HealthFormService,
    CustomerIntakeService,
  ],
  exports: [
    CustomersService,
    CustomerLifecycleService,
    CustomerHealthService,
    HealthFormService,
    CustomerIntakeService,
  ],
})
export class CustomersModule {}
