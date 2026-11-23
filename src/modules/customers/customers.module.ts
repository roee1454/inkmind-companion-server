import { Module } from '@nestjs/common';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { CustomerLifecycleService } from './customer-lifecycle.service.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { CustomerOverviewService } from './customer-overview.service.js';
import { CustomersController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';

@Module({
  imports: [SettingsModule, ProjectsModule],
  controllers: [CustomersController],
  providers: [
    CustomersService,
    CustomerLifecycleService,
    CustomerOverviewService,
  ],
  exports: [CustomersService, CustomerLifecycleService],
})
export class CustomersModule {}
