import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import {
  ImportPastChatsDto,
  ImportPastChatsResultDto,
  PastChatDto,
  PastChatsPageDto,
  PastChatsQueryDto,
  PastMessagesPageDto,
  PastMessagesQueryDto,
} from './past-chats.dto.js';
import { PastChatsService } from './past-chats.service.js';

@ApiTags('past-chats')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('past-chats')
export class PastChatsController {
  constructor(private readonly pastChats: PastChatsService) {}

  @Post('import')
  @AdminOnly()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Bring in WhatsApp chats from before the studio worked here (BC-202)',
    description:
      'Chats the app read from a file and staff chose. They make no customers and the bot does not answer them. Safe to repeat: a message already here is not added again.',
  })
  @ApiProblems(400, 403)
  @ZodResponse({ status: 200, type: ImportPastChatsResultDto })
  import(@Body() dto: ImportPastChatsDto): Promise<ImportPastChatsResultDto> {
    return this.pastChats.import(dto);
  }

  @Get()
  @ApiOperation({ summary: 'The past chats that did not become a conversation yet, newest message first' })
  @ApiProblems(400)
  @ZodResponse({ status: 200, type: PastChatsPageDto })
  list(@Query() query: PastChatsQueryDto): Promise<PastChatsPageDto> {
    return this.pastChats.list(query);
  }

  @Get(':id')
  @ApiProblems(404)
  @ZodResponse({ status: 200, type: PastChatDto })
  get(@Param('id') id: string): Promise<PastChatDto> {
    return this.pastChats.get(id);
  }

  @Get(':id/messages')
  @ApiProblems(400, 404)
  @ZodResponse({
    status: 200,
    type: PastMessagesPageDto,
    description: 'The newest messages, oldest first. Page back with `before`.',
  })
  messages(@Param('id') id: string, @Query() query: PastMessagesQueryDto): Promise<PastMessagesPageDto> {
    return this.pastChats.messages(id, query);
  }

  @Delete(':id')
  @AdminOnly()
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted, with its messages' })
  @ApiProblems(403, 404)
  remove(@Param('id') id: string): Promise<void> {
    return this.pastChats.remove(id);
  }

  @Delete()
  @AdminOnly()
  @HttpCode(204)
  @ApiOperation({ summary: 'Take back the whole import; chats that became a conversation stay' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiProblems(403)
  removeAll(): Promise<void> {
    return this.pastChats.removeAll();
  }
}
