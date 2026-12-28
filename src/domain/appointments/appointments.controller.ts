import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  AppointmentDto,
  AppointmentsQueryDto,
  CreateAppointmentDto,
  UpdateAppointmentDto,
} from './appointments.dto.js';
import { AppointmentsService } from './appointments.service.js';

@ApiTags('appointments')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  @ApiOperation({
    summary: 'Appointments, latest start first; optionally a time range',
  })
  @ZodResponse({ status: 200, type: [AppointmentDto] })
  list(@Query() query: AppointmentsQueryDto): Promise<AppointmentDto[]> {
    return this.appointments.list(query);
  }

  @Get(':id')
  @ApiProblems(404)
  @ZodResponse({ status: 200, type: AppointmentDto })
  get(@Param('id') id: string): Promise<AppointmentDto> {
    return this.appointments.get(id);
  }

  @Post()
  @ApiOperation({
    summary:
      'Book an appointment for a customer; a project is created unless one of the customer is given',
  })
  @ApiProblems(400, 404)
  @ZodResponse({ status: 201, type: AppointmentDto })
  create(@Body() dto: CreateAppointmentDto): Promise<AppointmentDto> {
    return this.appointments.create(dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Edit, move or change the status of an appointment',
    description:
      'A status change is stamped and logged; a moved appointment is logged as a reschedule. The customer is told on WhatsApp of another time or another artist unless `notifyCustomer` is false. A session completes only through `POST /payments/close-session` (it needs its final price).',
  })
  @ApiProblems(400, 403, 404, 409)
  @ZodResponse({ status: 200, type: AppointmentDto })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateAppointmentDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<AppointmentDto> {
    return this.appointments.update(id, dto, actor);
  }
}
