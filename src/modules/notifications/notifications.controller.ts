import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import {
  AffectedDto,
  NotificationListDto,
  NotificationSelectorDto,
  NotificationsQueryDto,
  UnreadCountDto,
  UnreadCountQueryDto,
} from './notifications.dto.js';
import { NotificationsService } from './notifications.service.js';

@ApiTags('notifications')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiProblems(400)
  @ZodResponse({
    status: 200,
    type: NotificationListDto,
    description: 'Newest first',
  })
  list(@Query() query: NotificationsQueryDto): Promise<NotificationListDto> {
    return this.notifications.list(query);
  }

  @Get('unread-count')
  @ZodResponse({ status: 200, type: UnreadCountDto })
  async unreadCount(
    @Query() query: UnreadCountQueryDto,
  ): Promise<UnreadCountDto> {
    return { count: await this.notifications.unreadCount(query.kind) };
  }

  @Post('read')
  @HttpCode(200)
  @ApiProblems(400)
  @ApiOperation({
    summary:
      'Mark read: some by id, all of one kind, or everything (`{"all": true}`). Exactly one selector is required.',
  })
  @ZodResponse({ status: 200, type: AffectedDto })
  async markRead(
    @Body() selector: NotificationSelectorDto,
  ): Promise<AffectedDto> {
    return { affected: await this.notifications.markRead(selector) };
  }

  @Post('delete')
  @HttpCode(200)
  @ApiProblems(400)
  @ApiOperation({
    summary:
      'Delete: some by id, all of one kind, or everything (`{"all": true}`). Exactly one selector is required.',
  })
  @ZodResponse({ status: 200, type: AffectedDto })
  async removeMany(
    @Body() selector: NotificationSelectorDto,
  ): Promise<AffectedDto> {
    return { affected: await this.notifications.remove(selector) };
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiProblems(404)
  @ApiNoContentResponse()
  async removeOne(@Param('id') id: string): Promise<void> {
    await this.notifications.removeOne(id);
  }
}
