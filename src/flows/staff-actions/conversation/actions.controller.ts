import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ATTACHMENT_MAX_BYTES } from '../../../platform/storage/media-file.rules.js';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import { MediaCategoryService } from './media-category.service.js';
import {
  ConnectionStatusDto,
  OkDto,
  PauseBotDto,
  ReactionDto,
  ResumeBotDto,
  SendAttachmentDto,
  SendMessageDto,
  SendTemplateDto,
  SetMediaCategoryDto,
  StartWithTemplateDto,
  StartWithTemplateResultDto,
  TemplatesDto,
} from './actions.dto.js';
import { ConversationActionsService, type UploadedFile as Upload } from './actions.service.js';
import { ReactionService } from './reaction.service.js';
import { TemplateActionsService } from '../templates/template-actions.service.js';

const OK: OkDto = { ok: true };

/** What staff do to a conversation: reply, take over, hand back to the bot. Booking decisions are the bot cards (`/v1/bot-cards`). */
@ApiTags('conversation-actions')
@ApiBearerAuth()
@ApiProblems(401, 404)
@Controller('conversations')
export class ConversationActionsController {
  constructor(
    private readonly actions: ConversationActionsService,
    private readonly media: MediaCategoryService,
    private readonly templates: TemplateActionsService,
    private readonly reactions: ReactionService,
  ) {}

  @Post('start-with-template')
  @ApiOperation({
    summary: 'Open a conversation with a customer through an approved template',
    description:
      'An existing customer or a phone number (a customer is created when there is none). The way to write first, outside the 24-hour window.',
  })
  @ApiProblems(400, 409, 502)
  @ZodResponse({ status: 201, type: StartWithTemplateResultDto })
  startWithTemplate(
    @CurrentUser() staff: AuthUser,
    @Body() dto: StartWithTemplateDto,
  ) {
    return this.templates.startWithTemplate(staff, dto);
  }

  @Post(':id/attachments')
  @ApiOperation({
    summary: 'Send a picture, a video or a file and take the conversation over',
    description:
      'BC-069. JPEG and PNG up to 5 MB go as a picture, MP4 up to 16 MB as a video, anything else (or bigger, up to 25 MB) as a file. The file is kept in storage. 409 `whatsapp_window_closed` after 24 hours without a customer message.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary', description: 'Up to 25 MB' },
        caption: { type: 'string', maxLength: 1024 },
        filename: { type: 'string', maxLength: 200 },
        replyToWamid: { type: 'string' },
        clientId: { type: 'string', format: 'uuid' },
      },
    },
  })
  @ApiProblems(400, 409, 413, 502)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: ATTACHMENT_MAX_BYTES, files: 1 } }))
  @ZodResponse({ status: 201, type: MessageDto })
  sendAttachment(
    @Param('id') id: string,
    @CurrentUser() staff: AuthUser,
    @UploadedFile() file: Upload | undefined,
    @Body() dto: SendAttachmentDto,
  ) {
    return this.actions.sendAttachment(id, staff, file, dto);
  }

  @Post(':id/messages')
  @ApiOperation({
    summary: 'Send a staff text and take the conversation over',
    description:
      'Cancels a pending bot turn and sets the conversation to staff handling. 409 `whatsapp_window_closed` after 24 hours without a customer message: use a template.',
  })
  @ApiProblems(400, 409, 502)
  @ZodResponse({ status: 201, type: MessageDto })
  send(
    @Param('id') id: string,
    @CurrentUser() staff: AuthUser,
    @Body() dto: SendMessageDto,
  ) {
    return this.actions.sendMessage(id, staff, dto);
  }

  @Post(':id/template')
  @ApiOperation({
    summary: 'Send an approved WhatsApp template to the conversation',
  })
  @ApiProblems(409, 502)
  @ZodResponse({ status: 201, type: MessageDto })
  template(
    @Param('id') id: string,
    @CurrentUser() staff: AuthUser,
    @Body() dto: SendTemplateDto,
  ) {
    return this.templates.sendTemplate(id, staff, dto);
  }

  @Post(':id/take-over')
  @HttpCode(200)
  @ApiOperation({ summary: 'Silence the bot without sending a message' })
  @ApiProblems(409)
  @ZodResponse({ status: 200, type: OkDto })
  async takeOver(@Param('id') id: string): Promise<OkDto> {
    await this.actions.takeOver(id);
    return OK;
  }

  @Post(':id/cancel-bot-turn')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Stop a pending or running bot turn, leaving the conversation as it is',
  })
  @ZodResponse({ status: 200, type: OkDto })
  async cancelBotTurn(@Param('id') id: string): Promise<OkDto> {
    await this.actions.cancelBotTurn(id);
    return OK;
  }

  @Post(':id/resume-bot')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Hand the conversation back to the bot',
    description: 'Optionally running a turn now (needs the 24-hour window open): the bot answers what the customer left unanswered, or goes on with the booking from what staff and the customer settled.',
  })
  @ApiProblems(409)
  @ZodResponse({ status: 200, type: OkDto })
  async resume(
    @Param('id') id: string,
    @CurrentUser() staff: AuthUser,
    @Body() dto: ResumeBotDto,
  ): Promise<OkDto> {
    await this.actions.resumeBot(id, staff, dto);
    return OK;
  }

  @Post(':id/pause')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Pause the bot in this conversation until a time (B-60)',
    description: 'The bot and its timer messages stay silent until then, and it then answers what the customer left unanswered. Staff can still write; take-over or resume-bot ends the pause early.',
  })
  @ApiProblems(400, 409)
  @ZodResponse({ status: 200, type: OkDto })
  async pause(@Param('id') id: string, @CurrentUser() staff: AuthUser, @Body() dto: PauseBotDto): Promise<OkDto> {
    await this.actions.pause(id, staff, dto);
    return OK;
  }

  @Post(':id/block')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Block the customer (B-60)',
    description: 'Their messages are kept but never answered, staff are not notified, and no bot or timer message goes out until unblocked.',
  })
  @ZodResponse({ status: 200, type: OkDto })
  async block(@Param('id') id: string, @CurrentUser() staff: AuthUser): Promise<OkDto> {
    await this.actions.block(id, staff);
    return OK;
  }

  @Post(':id/unblock')
  @HttpCode(200)
  @ApiOperation({ summary: 'Unblock the customer: the bot answers their next message (B-60)' })
  @ZodResponse({ status: 200, type: OkDto })
  async unblock(@Param('id') id: string, @CurrentUser() staff: AuthUser): Promise<OkDto> {
    await this.actions.unblock(id, staff);
    return OK;
  }

  @Patch('messages/:messageId/media-category')
  @ApiOperation({
    summary: "Tag a message's file as an inspiration image or a receipt",
  })
  @ZodResponse({ status: 200, type: OkDto })
  async setMediaCategory(
    @Param('messageId') messageId: string,
    @Body() dto: SetMediaCategoryDto,
  ): Promise<OkDto> {
    await this.media.setMediaCategory(messageId, dto.category);
    return OK;
  }

  @Put('messages/:messageId/reaction')
  @ApiOperation({
    summary: 'React to a message with an emoji, or take the reaction back (BC-198)',
    description:
      'The customer sees it on the message. It leaves the conversation as it is: the bot goes on answering. 409 `whatsapp_window_closed` after 24 hours without a customer message, `message_not_reactable` for a message older than 30 days or one that never reached the customer.',
  })
  @ApiProblems(400, 409, 502)
  @ZodResponse({ status: 200, type: MessageDto })
  react(@Param('messageId') messageId: string, @Body() dto: ReactionDto) {
    return this.reactions.react(messageId, dto.emoji);
  }
}

/** WhatsApp status and templates, for every signed-in member. */
@ApiTags('whatsapp')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('whatsapp')
export class WhatsAppStaffController {
  constructor(
    private readonly actions: ConversationActionsService,
    private readonly templates: TemplateActionsService,
  ) {}

  @Get('connection-status')
  @ZodResponse({ status: 200, type: ConnectionStatusDto })
  status(): ConnectionStatusDto {
    return this.actions.connectionStatus();
  }

  @Get('templates')
  @ApiOperation({
    summary: "Approved Meta templates (the studio's own, not Meta samples)",
  })
  @ZodResponse({ status: 200, type: TemplatesDto })
  list(): Promise<TemplatesDto> {
    return this.templates.listTemplates();
  }
}
