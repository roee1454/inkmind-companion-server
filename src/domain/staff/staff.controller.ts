import {
  Body,
  Controller,
  Delete,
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
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiNoContentResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import type { AuthUser } from '../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../platform/common/auth/current-user.decorator.js';
import { AdminOnly } from '../../platform/common/auth/roles.decorator.js';
import {
  CreateStaffDto,
  CreateStaffResultDto,
  InviteResultDto,
  StaffDto,
  UpdateStaffDto,
} from './staff.dto.js';
import { StaffService } from './staff.service.js';

@ApiTags('staff')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('staff')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get()
  @ZodResponse({
    status: 200,
    type: [StaffDto],
    description: 'Every staff member, by name',
  })
  list(): Promise<StaffDto[]> {
    return this.staff.list();
  }

  @ApiProblems(404)
  @Get(':id')
  @ZodResponse({ status: 200, type: StaffDto })
  get(@Param('id') id: string): Promise<StaffDto> {
    return this.staff.get(id);
  }

  @ApiProblems(400, 409)
  @AdminOnly()
  @Post()
  @ZodResponse({
    status: 201,
    type: CreateStaffResultDto,
    description: 'Member created and invited',
  })
  create(@Body() dto: CreateStaffDto): Promise<CreateStaffResultDto> {
    return this.staff.create(dto);
  }

  @ApiProblems(400, 404, 409)
  @Patch(':id')
  @ZodResponse({
    status: 200,
    type: StaffDto,
    description:
      'Admins may edit anyone; everyone may edit themselves, except role and status',
  })
  update(
    @Param('id') id: string,
    @Body() dto: UpdateStaffDto,
    @CurrentUser() actor: AuthUser,
  ): Promise<StaffDto> {
    return this.staff.update(id, dto, actor);
  }

  @ApiProblems(403, 404)
  @AdminOnly()
  @Delete(':id/google-link')
  @ZodResponse({
    status: 200,
    type: StaffDto,
    description:
      'Releases the Google account pinned to the member; their next Google sign-in with the same address pins a new one',
  })
  unlinkGoogle(@Param('id') id: string): Promise<StaffDto> {
    return this.staff.unlinkGoogleAccount(id);
  }

  @ApiProblems(404, 413, 415)
  @Put(':id/avatar')
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description: 'PNG, JPEG or WebP, up to 5 MB',
        },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file'))
  @ZodResponse({
    status: 200,
    type: StaffDto,
    description: 'Admins may set anyone’s picture; members their own',
  })
  setAvatar(
    @Param('id') id: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
    @CurrentUser() actor: AuthUser,
  ): Promise<StaffDto> {
    return this.staff.setAvatar(id, file, actor);
  }

  @ApiProblems(404)
  @Delete(':id/avatar')
  @ZodResponse({ status: 200, type: StaffDto })
  removeAvatar(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<StaffDto> {
    return this.staff.removeAvatar(id, actor);
  }

  @ApiProblems(404, 409)
  @AdminOnly()
  @Post(':id/invite')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: InviteResultDto,
    description: 'A new invite link for a member who has not accepted yet',
  })
  resendInvite(@Param('id') id: string): Promise<InviteResultDto> {
    return this.staff.resendInvite(id);
  }

  @ApiProblems(404, 409)
  @AdminOnly()
  @Delete(':id')
  @HttpCode(204)
  @ApiNoContentResponse({
    description: 'Member deleted. The last active owner cannot be deleted.',
  })
  async remove(
    @Param('id') id: string,
    @CurrentUser() actor: AuthUser,
  ): Promise<void> {
    await this.staff.remove(id, actor);
  }
}
