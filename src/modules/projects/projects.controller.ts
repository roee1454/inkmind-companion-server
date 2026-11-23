import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  MarkLostDto,
  MovedAppointmentDto,
  OpenProjectDto,
  OpenProjectsQueryDto,
  PipelineDto,
  ProjectDetailsDto,
  UpdateProjectDto,
} from './projects.dto.js';
import { PipelineService } from './pipeline.service.js';
import { ProjectReadService } from './project-read.service.js';
import { ProjectsService } from './projects.service.js';

@ApiTags('projects')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('projects')
export class ProjectsController {
  constructor(
    private readonly projects: ProjectsService,
    private readonly read: ProjectReadService,
    private readonly pipeline: PipelineService,
  ) {}

  @Get('pipeline')
  @ApiOperation({
    summary:
      'The leads board: every project the viewer may see, plus customers who never asked to book',
  })
  @ZodResponse({ status: 200, type: PipelineDto })
  board(@CurrentUser() actor: AuthUser): Promise<PipelineDto> {
    return this.pipeline.load(actor);
  }

  @Get('open')
  @ApiOperation({
    summary: "A customer's projects that are neither completed nor lost",
  })
  @ZodResponse({ status: 200, type: [OpenProjectDto] })
  open(@Query() query: OpenProjectsQueryDto): Promise<OpenProjectDto[]> {
    return this.read.listOpen(query);
  }

  @Get(':id')
  @ApiProblems(404)
  @ZodResponse({ status: 200, type: ProjectDetailsDto })
  details(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<ProjectDetailsDto> {
    return this.read.details(id, actor);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Name, quote and session estimate; the stage stays',
  })
  @ApiProblems(400, 403, 404)
  @ZodResponse({ status: 200, type: ProjectDetailsDto })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateProjectDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<ProjectDetailsDto> {
    return this.projects.update(id, dto, actor);
  }

  @Post(':id/lost')
  @HttpCode(200)
  @ApiOperation({ summary: 'Mark the project as lost, with a reason' })
  @ApiProblems(403, 404, 409)
  @ZodResponse({ status: 200, type: ProjectDetailsDto })
  lost(
    @Param('id') id: string,
    @Body() dto: MarkLostDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<ProjectDetailsDto> {
    return this.projects.markLost(id, dto, actor);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @ApiOperation({ summary: 'Undo "lost" or "completed"' })
  @ApiProblems(403, 404, 409)
  @ZodResponse({ status: 200, type: ProjectDetailsDto })
  reopen(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<ProjectDetailsDto> {
    return this.projects.reopen(id, actor);
  }

  @Post(':id/complete')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Mark the project completed by hand (closing its last session does this too)',
  })
  @ApiProblems(403, 404, 409)
  @ZodResponse({ status: 200, type: ProjectDetailsDto })
  complete(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<ProjectDetailsDto> {
    return this.projects.complete(id, actor);
  }

  @Put(':id/appointments/:appointmentId')
  @ApiOperation({
    summary:
      "File an appointment under this project (it must be the customer's)",
  })
  @ApiProblems(400, 403, 404)
  @ZodResponse({ status: 200, type: MovedAppointmentDto })
  attach(
    @Param('id') id: string,
    @Param('appointmentId') appointmentId: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<MovedAppointmentDto> {
    return this.projects.moveAppointment(appointmentId, id, actor);
  }

  @Post('from-appointment/:appointmentId')
  @ApiOperation({
    summary: 'Split an appointment out into a new project of its own',
  })
  @ApiProblems(403, 404)
  @ZodResponse({ status: 201, type: MovedAppointmentDto })
  split(
    @Param('appointmentId') appointmentId: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<MovedAppointmentDto> {
    return this.projects.moveAppointment(appointmentId, 'new', actor);
  }
}
