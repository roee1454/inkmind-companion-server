import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { ProjectFilesService } from './files/project-files.service.js';
import { InquiryProjectService } from './inquiry/inquiry-project.service.js';
import { ProjectCredit } from './ledger/project-credit.service.js';
import { PipelineService } from './pipeline/pipeline.service.js';
import { ProjectReadService } from './project-read.service.js';
import { ProjectStageService } from './stage/stage.service.js';
import { ProjectsController } from './projects.controller.js';
import { ProjectsService } from './projects.service.js';

const SHARED = [
  ProjectsService,
  ProjectReadService,
  PipelineService,
  ProjectStageService,
  InquiryProjectService,
  ProjectFilesService,
  ProjectCredit,
];

@Module({
  imports: [ConversationsModule],
  controllers: [ProjectsController],
  providers: SHARED,
  exports: SHARED,
})
export class ProjectsModule {}
