import { Controller, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { MovedAppointmentDto } from '../../domain/projects/projects.dto.js';
import { AppointmentsService } from './appointments.service.js';

/** The two project routes that change an appointment, so they are served from the appointment side. */
@ApiTags('projects')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('projects')
export class ProjectAppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Put(':id/appointments/:appointmentId')
  @ApiOperation({
    operationId: 'ProjectsController_attach',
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
    return this.appointments.moveToProject(appointmentId, id, actor);
  }

  @Post('from-appointment/:appointmentId')
  @ApiOperation({
    operationId: 'ProjectsController_split',
    summary: 'Split an appointment out into a new project of its own',
  })
  @ApiProblems(403, 404)
  @ZodResponse({ status: 201, type: MovedAppointmentDto })
  split(
    @Param('appointmentId') appointmentId: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<MovedAppointmentDto> {
    return this.appointments.moveToProject(appointmentId, 'new', actor);
  }
}
