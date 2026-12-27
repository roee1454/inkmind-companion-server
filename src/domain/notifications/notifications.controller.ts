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
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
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
    description:
      'Newest first: the notifications that reach the caller at the level they chose (`notificationLevel` of their staff record)',
  })
  list(
    @Query() query: NotificationsQueryDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<NotificationListDto> {
    return this.notifications.list(query, actor.id);
  }

  @Get('unread-count')
  @ZodResponse({ status: 200, type: UnreadCountDto })
  async unreadCount(
    @Query() query: UnreadCountQueryDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<UnreadCountDto> {
    return {
      count: await this.notifications.unreadCount(actor.id, query.kind),
    };
  }

  @Post('read')
  @HttpCode(200)
  @ApiProblems(400)
  @ApiOperation({
    summary:
      'Mark read: some by id, all of one kind, or everything (`{"all": true}`), among the notifications that reach the caller. Exactly one selector is required.',
  })
  @ZodResponse({ status: 200, type: AffectedDto })
  async markRead(
    @Body() selector: NotificationSelectorDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<AffectedDto> {
    return { affected: await this.notifications.markRead(selector, actor.id) };
  }

  @Post('delete')
  @HttpCode(200)
  @ApiProblems(400)
  @ApiOperation({
    summary:
      'Delete: some by id, all of one kind, or everything (`{"all": true}`), among the notifications that reach the caller. Exactly one selector is required.',
  })
  @ZodResponse({ status: 200, type: AffectedDto })
  async removeMany(
    @Body() selector: NotificationSelectorDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<AffectedDto> {
    return { affected: await this.notifications.remove(selector, actor.id) };
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiProblems(404)
  @ApiNoContentResponse()
  async removeOne(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<void> {
    await this.notifications.removeOne(id, actor.id);
  }
}
