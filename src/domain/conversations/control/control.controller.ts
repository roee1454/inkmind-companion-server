import { Body, Controller, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { BotLevelOverrideDto, ConversationLanguageDto } from './control.dto.js';
import { ConversationControlService } from './control.service.js';

@ApiTags('conversations')
@ApiBearerAuth()
@ApiProblems(401, 404)
@Controller('conversations')
export class ConversationControlController {
  constructor(private readonly control: ConversationControlService) {}

  @Put(':id/bot-level')
  @ApiOperation({ summary: "Set this conversation's bot level, or null to follow the studio (new engine)" })
  @ZodResponse({ status: 200, type: BotLevelOverrideDto })
  async setBotLevel(@Param('id') id: string, @Body() dto: BotLevelOverrideDto): Promise<BotLevelOverrideDto> {
    return { level: await this.control.setBotLevel(id, dto.level) };
  }

  @Put(':id/language')
  @ApiOperation({ summary: 'Set the language the bot writes to this customer in (Hebrew or English); a later customer message in the other language changes it again' })
  @ZodResponse({ status: 200, type: ConversationLanguageDto })
  async setLanguage(@Param('id') id: string, @Body() dto: ConversationLanguageDto): Promise<ConversationLanguageDto> {
    return { language: await this.control.setLanguage(id, dto.language) };
  }
}
