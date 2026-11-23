import { Module } from '@nestjs/common';
import { ProjectsModule } from '../../modules/projects/projects.module.js';
import { ProjectChipController } from './project-chip.controller.js';

@Module({ imports: [ProjectsModule], controllers: [ProjectChipController] })
export class ViewsModule {}
