import { Controller, Get, Param, Redirect } from '@nestjs/common';
import { ApiBearerAuth, ApiResponse, ApiTags } from '@nestjs/swagger';
import { domainError } from '../../common/errors/domain-error.js';
import { ApiProblems } from '../../common/http/api-problems.decorator.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { ObjectStorage } from '../../infra/storage/object-storage.js';

/** Where a stored media file is served (a stable, authenticated link; the file itself sits in private storage). */
export const messageMediaPath = (messageId: string) =>
  `/v1/messages/${messageId}/media`;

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
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorage,
  ) {}

  @Get(':id/media')
  @Redirect()
  @ApiResponse({
    status: 302,
    description: 'Redirects to a time-limited link to the file',
  })
  async media(@Param('id') id: string) {
    const message = await this.prisma.message.findUnique({
      where: { id },
      select: { mediaKey: true },
    });
    if (!message?.mediaKey)
      throw domainError(404, 'media_not_found', 'לא נמצא קובץ להודעה.');
    return {
      url: await this.storage.signedUrl(message.mediaKey),
      statusCode: 302,
    };
  }
}
