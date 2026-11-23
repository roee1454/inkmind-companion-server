import { Module } from '@nestjs/common';
import { PipelineService } from './pipeline.service.js';
import { ProjectReadService } from './project-read.service.js';
import { ProjectStageService } from './project-stage.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

@Module({
  controllers: [ProjectsController],
  providers: [
    ProjectsService,
    ProjectReadService,
    PipelineService,
    ProjectStageService,
  ],
  exports: [
    ProjectsService,
    ProjectReadService,
    PipelineService,
    ProjectStageService,
  ],
})
export class ProjectsModule {}
