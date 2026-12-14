import { Body, Controller, Get, HttpCode, Param, ParseEnumPipe, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { BotCardDecisionDto, BotCardsDto } from './cards.dto.js';
import { CARD_KINDS, type CardKind } from './cards.rules.js';
import { BotCardsService } from './cards.service.js';

const KINDS = Object.fromEntries(CARD_KINDS.map((k) => [k, k])) as Record<CardKind, CardKind>;

/** Staff decisions the new bot engine waits for: estimates, slot approvals, payment proofs, flagged health forms. */
@ApiTags('bot-cards')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('bot-cards')
export class BotCardsController {
  constructor(private readonly cards: BotCardsService) {}

  @Get()
  @ApiOperation({ summary: 'The decision cards waiting for staff, oldest first' })
  @ZodResponse({ status: 200, type: BotCardsDto })
  list() {
    return this.cards.list();
  }

  @Post(':kind/:id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Decide a card',
    description:
      'Runs the decision through the machines and tells the customer what it changed. 409 `bot_card_not_open` when the card was already decided; 400 `bot_card_action_invalid` for an action the card does not take.',
  })
  @ApiParam({ name: 'kind', enum: CARD_KINDS })
  @ApiProblems(400, 409, 502)
  async act(
    @Param('kind', new ParseEnumPipe(KINDS)) kind: CardKind,
    @Param('id') id: string,
    @Body() dto: BotCardDecisionDto,
    @CurrentUser() staff: AuthUser,
  ): Promise<void> {
    await this.cards.act(kind, id, dto.decision, staff);
  }
}
