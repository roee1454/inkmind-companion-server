import {
  Body,
  Controller,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import { MAX_VOICE_NOTE_BYTES } from '../../../domain/conversations/messages/voice-notes.service.js';
import { SendVoiceNoteDto } from './voice-notes.dto.js';
import { StaffVoiceNotes } from './voice-notes.service.js';

@ApiTags('conversation-actions')
@ApiBearerAuth()
@ApiProblems(401, 404)
@Controller('conversations')
export class VoiceNotesController {
  constructor(private readonly voiceNotes: StaffVoiceNotes) {}

  @Post(':id/voice-notes')
  @ApiOperation({
    summary: 'Send a staff voice note and take the conversation over',
    description:
      'The recording in any common format (AAC/M4A, WebM, Ogg, MP3); the customer gets a WhatsApp voice note. Cancels a pending bot turn. 409 `whatsapp_window_closed` after 24 hours without a customer message.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'The recording, up to 16 MB',
        },
        clientId: { type: 'string', format: 'uuid' },
        replyToWamid: { type: 'string' },
      },
    },
  })
  @ApiProblems(400, 409, 413, 415, 502)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_VOICE_NOTE_BYTES + 1 } }),
  )
  @ZodResponse({ status: 201, type: MessageDto })
  send(
    @Param('id') id: string,
    @CurrentUser() staff: AuthUser,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @Body() dto: SendVoiceNoteDto,
  ) {
    return this.voiceNotes.send(id, staff, file?.buffer, dto);
  }
}
