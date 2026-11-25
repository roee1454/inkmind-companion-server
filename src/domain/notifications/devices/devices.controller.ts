import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Get,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import {
  DeviceDto,
  RegisterDeviceDto,
  TestPushResultDto,
  VapidKeyDto,
} from './devices.dto.js';
import { DevicesService } from './devices.service.js';

@ApiTags('devices')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get('vapid-key')
  @ZodResponse({
    status: 200,
    type: VapidKeyDto,
    description:
      'The public key a browser needs to subscribe; null when Web Push is not configured',
  })
  vapidKey(): VapidKeyDto {
    return this.devices.vapidKey();
  }

  @Post()
  @HttpCode(200)
  @ApiProblems(400)
  @ZodResponse({
    status: 200,
    type: DeviceDto,
    description: 'Registers or refreshes a device for push notifications',
  })
  register(
    @Body() dto: RegisterDeviceDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<DeviceDto> {
    return this.devices.register(dto, actor.id);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiProblems(404)
  @ApiNoContentResponse({ description: 'Device unregistered' })
  async unregister(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<void> {
    await this.devices.unregister(id, actor);
  }

  @Post('test')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: TestPushResultDto,
    description: 'Sends a test push to the caller’s devices',
  })
  test(@CurrentUser() actor: AuthUser): Promise<TestPushResultDto> {
    return this.devices.sendTest(actor.id);
  }
}
