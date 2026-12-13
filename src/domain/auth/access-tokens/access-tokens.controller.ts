import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import {
  AccessTokenDto,
  CreateAccessTokenDto,
  CreatedAccessTokenDto,
} from './access-tokens.dto.js';
import { AccessTokensService } from './access-tokens.service.js';

@ApiTags('access-tokens')
@ApiBearerAuth()
@ApiProblems(401, 403)
@AdminOnly()
@Controller('access-tokens')
export class AccessTokensController {
  constructor(private readonly tokens: AccessTokensService) {}

  @Get()
  @ApiOperation({
    summary: 'The signed-in member’s access tokens for the MCP endpoint',
  })
  @ZodResponse({ status: 200, type: [AccessTokenDto] })
  list(@CurrentUser() actor: AuthUser): Promise<AccessTokenDto[]> {
    return this.tokens.list(actor);
  }

  @Post()
  @ApiOperation({
    summary: 'Create an access token for an MCP client',
    description:
      'The token acts as the signed-in member, with their role. `token` is returned once and cannot be read again.',
  })
  @ApiProblems(400)
  @ZodResponse({ status: 201, type: CreatedAccessTokenDto })
  create(
    @CurrentUser() actor: AuthUser,
    @Body() dto: CreateAccessTokenDto,
  ): Promise<CreatedAccessTokenDto> {
    return this.tokens.create(actor, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse()
  @ApiOperation({ summary: 'Revoke an access token' })
  @ApiProblems(404)
  async revoke(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.tokens.revoke(actor, id);
  }
}
