import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { InquiryProjectService } from './inquiry-project.service.js';
import { PipelineService } from './pipeline.service.js';
import { ProjectReadService } from './project-read.service.js';
import { ProjectStageService } from './project-stage.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

const SHARED = [
  ProjectsService,
  ProjectReadService,
  PipelineService,
  ProjectStageService,
  InquiryProjectService,
];

@Module({
  imports: [ConversationsModule],
  controllers: [ProjectsController],
  providers: SHARED,
  exports: SHARED,
})
export class ProjectsModule {}
