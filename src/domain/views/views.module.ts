import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';
import { CustomerOverviewController } from './customer-overview.controller.js';
import { CustomerOverviewService } from './customer-overview.service.js';
import { LeadsController } from './leads.controller.js';
import { LeadsService } from './leads.service.js';
import { ProjectChipController } from './project-chip.controller.js';

@Module({
  imports: [CustomersModule, ProjectsModule],
  controllers: [
    AnalyticsController,
    CustomerOverviewController,
    LeadsController,
    ProjectChipController,
  ],
  providers: [AnalyticsService, CustomerOverviewService, LeadsService],
})
export class ViewsModule {}
