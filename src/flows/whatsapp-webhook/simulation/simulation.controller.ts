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
import { SimulationRuns } from '../../../domain/costs/simulation-runs/simulation-runs.service.js';
import { SimulatedMessageDto, StartSimulationRunDto } from './simulation.dto.js';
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
  constructor(
    private readonly simulation: SimulationService,
    private readonly runs: SimulationRuns,
  ) {}

  /** BC-091: the bot answers simulated customers only while a run is open, up to its budget. */
  @Post('run')
  startRun(@Body() dto: StartSimulationRunDto) {
    return this.runs.start(dto.budgetUsd, null);
  }

  @Get('run')
  async run() {
    return { run: await this.runs.latest() };
  }

  @Post('run/stop')
  @HttpCode(200)
  async stopRun() {
    return { run: await this.runs.stop() };
  }

  @Post('messages')
  @HttpCode(200)
  send(@Body() dto: SimulatedMessageDto) {
    return this.simulation.send(dto);
  }

  @Get('conversations/:phone')
  transcript(@Param('phone') phone: string) {
    return this.simulation.transcript(phone);
  }
}
