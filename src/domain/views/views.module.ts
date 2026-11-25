import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { AnalyticsController } from './analytics/analytics.controller.js';
import { AnalyticsService } from './analytics/analytics.service.js';
import { CustomerOverviewController } from './customer-overview/customer-overview.controller.js';
import { CustomerOverviewService } from './customer-overview/customer-overview.service.js';
import { LeadsController } from './leads/leads.controller.js';
import { LeadsService } from './leads/leads.service.js';
import { ProjectChipController } from './project-chip/project-chip.controller.js';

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
