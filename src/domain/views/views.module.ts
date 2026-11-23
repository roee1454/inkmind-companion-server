import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { CustomerOverviewController } from './customer-overview.controller.js';
import { CustomerOverviewService } from './customer-overview.service.js';
import { ProjectChipController } from './project-chip.controller.js';

@Module({
  imports: [CustomersModule, ProjectsModule],
  controllers: [CustomerOverviewController, ProjectChipController],
  providers: [CustomerOverviewService],
})
export class ViewsModule {}
