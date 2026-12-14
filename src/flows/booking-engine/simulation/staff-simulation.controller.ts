import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { z } from 'zod';
import { workWindowSchema } from '../../../domain/staff/staff.dto.js';
import { Public } from '../../../platform/common/auth/public.decorator.js';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { SimulationTokenGuard } from '../../../platform/common/auth/simulation-token.guard.js';
import { CARD_KINDS, cardActionSchema } from '../staff/cards.rules.js';
import { StaffSimulation } from './staff-simulation.service.js';

const cardActionInput = z.object({ kind: z.enum(CARD_KINDS), entityId: z.string().min(1), decision: cardActionSchema });
const healthFormInput = z.object({ phone: z.string().min(1), flagged: z.boolean().default(false) });
const artistInput = z.object({ name: z.string().trim().min(2), workHours: z.array(workWindowSchema).min(1), portfolioUrl: z.url().optional() });

/**
 * `StaffSimulationTools` over HTTP with the simulation token, for clients whose MCP tool list predates them. Staff
 * actions are done as the studio's owner. Not in the OpenAPI document; off unless `SIMULATION_TOKEN` is set.
 */
@ApiExcludeController()
@Public()
@SkipThrottle()
@UseGuards(SimulationTokenGuard)
@Controller('simulation/staff')
export class StaffSimulationController {
  constructor(private readonly simulation: StaffSimulation) {}

  @Get('cards')
  cards(@Query('phone') phone?: string) {
    return this.simulation.cards(phone);
  }

  @Post('cards')
  @HttpCode(200)
  async act(@Body() body: unknown) {
    const input = parse(cardActionInput, body);
    return this.simulation.act(input.kind, input.entityId, input.decision, await this.simulation.owner());
  }

  @Post('health-form')
  @HttpCode(200)
  fileHealthForm(@Body() body: unknown) {
    const input = parse(healthFormInput, body);
    return this.simulation.fileHealthForm(input.phone, input.flagged);
  }

  @Post('artists')
  @HttpCode(200)
  async addArtist(@Body() body: unknown) {
    return this.simulation.addArtist(parse(artistInput, body), await this.simulation.owner());
  }
}

function parse<T extends z.ZodType>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) throw domainError('validation_failed', r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}
