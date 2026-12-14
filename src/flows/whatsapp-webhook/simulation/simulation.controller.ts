import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../../platform/common/auth/public.decorator.js';
import { SimulatedMessageDto } from './simulation.dto.js';
import { SimulationService } from './simulation.service.js';
import { SimulationTokenGuard } from '../../../platform/common/auth/simulation-token.guard.js';

/**
 * Test customers for the bot: a message from a `+999…` number goes through the same path as Meta's webhook, and
 * the answer comes back in the response. Not in the OpenAPI document; off unless `SIMULATION_TOKEN` is set.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@UseGuards(SimulationTokenGuard)
@Controller('simulation')
export class SimulationController {
  constructor(private readonly simulation: SimulationService) {}

  @Post('messages')
  @HttpCode(200)
  send(@Body() dto: SimulatedMessageDto) {
    return this.simulation.send(dto);
  }

  @Post('conversations/:phone/confirm')
  @HttpCode(200)
  confirm(@Param('phone') phone: string) {
    return this.simulation.confirmAppointment(phone);
  }

  @Get('conversations/:phone')
  transcript(@Param('phone') phone: string) {
    return this.simulation.transcript(phone);
  }
}
