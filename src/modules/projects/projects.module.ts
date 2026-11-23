import { Module } from '@nestjs/common';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { PipelineService } from './pipeline.service.js';
import { ProjectReadService } from './project-read.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

@Module({
  imports: [SchedulingModule],
  controllers: [ProjectsController],
  providers: [ProjectsService, ProjectReadService, PipelineService],
  exports: [ProjectsService, ProjectReadService, PipelineService],
})
export class ProjectsModule {}
