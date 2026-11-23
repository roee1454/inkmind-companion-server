import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { StudioSettingsDto, UpdateStudioSettingsDto } from './studio.dto.js';
import { StudioSettingsService } from './studio-settings.service.js';

@ApiTags('settings')
@ApiBearerAuth()
@ApiProblems(401, 403)
@Controller('settings/studio')
export class StudioSettingsController {
  constructor(private readonly studio: StudioSettingsService) {}

  @Get()
  @ZodResponse({ status: 200, type: StudioSettingsDto })
  get(): Promise<StudioSettingsDto> {
    return this.studio.get();
  }

  @AdminOnly()
  @ApiProblems(400)
  @Patch()
  @ZodResponse({ status: 200, type: StudioSettingsDto })
  update(@Body() dto: UpdateStudioSettingsDto): Promise<StudioSettingsDto> {
    return this.studio.update(dto);
  }

  @AdminOnly()
  @ApiProblems(400, 413, 415)
  @Put('logo')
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
    type: StudioSettingsDto,
    description: 'Settings with the new logo link',
  })
  setLogo(
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ): Promise<StudioSettingsDto> {
    return this.studio.setLogo(file);
  }

  @AdminOnly()
  @Delete('logo')
  @ZodResponse({
    status: 200,
    type: StudioSettingsDto,
    description: 'Settings without a logo',
  })
  removeLogo(): Promise<StudioSettingsDto> {
    return this.studio.removeLogo();
  }
}
