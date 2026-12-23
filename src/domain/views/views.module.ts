import { Module } from '@nestjs/common';
import { ProjectsModule } from '../projects/projects.module.js';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { AnalyticsController } from './analytics/analytics.controller.js';
import { AnalyticsService } from './analytics/analytics.service.js';
import { ProjectChipController } from './project-chip/project-chip.controller.js';

@Module({
  imports: [ProjectsModule, WhatsAppModule],
  controllers: [AnalyticsController, ProjectChipController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class ViewsModule {}
