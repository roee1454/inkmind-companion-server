import { Controller, Get, Param, Redirect } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import { domainError } from '../../../platform/common/errors/domain-error.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { MessagesService } from './messages.service.js';

/**
 * A stable address for a message's file. Receipts, health declarations and reference images on an
 * appointment point here instead of at a time-limited link, which would expire.
 */
@ApiTags('conversations')
@ApiBearerAuth()
@ApiProblems(401, 404)
@Controller('messages')
export class MessageMediaController {
  constructor(
    private readonly messages: MessagesService,
    private readonly storage: ObjectStorage,
  ) {}

  @Get(':id/media')
  @Redirect()
  @ApiResponse({
    status: 302,
    description: 'Redirects to a time-limited link to the file',
  })
  async media(@Param('id') id: string) {
    const mediaKey = await this.messages.mediaKeyOf(id);
    if (!mediaKey)
      throw domainError(404, 'media_not_found', 'לא נמצא קובץ להודעה.');
    return {
      url: await this.storage.signedUrl(mediaKey),
      statusCode: 302,
    };
  }
}
