import { Module } from '@nestjs/common';
import { SchedulingCoreModule } from '../scheduling/scheduling-core.module.js';
import { PipelineService } from './pipeline.service.js';
import { ProjectReadService } from './project-read.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

@Module({
  imports: [SchedulingCoreModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectReadService, PipelineService],
  exports: [ProjectsService, ProjectReadService, PipelineService],
})
export class ProjectsModule {}
