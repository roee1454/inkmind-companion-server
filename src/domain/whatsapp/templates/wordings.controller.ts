import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { SubmitWordingDto, TemplateWordingDto, TemplateWordingsDto, UseWordingDto } from './wordings.dto.js';
import { TemplateWordings } from './wordings.service.js';

/** The studio's own wordings of its WhatsApp templates, sent to Meta for approval from the app (BC-101). */
@ApiTags('whatsapp')
@ApiBearerAuth()
@ApiProblems(401)
@Controller('whatsapp/template-wordings')
export class TemplateWordingsController {
  constructor(private readonly wordings: TemplateWordings) {}

  @Get()
  @ApiOperation({
    summary: 'Every template with its original on Meta and the wordings sent for it',
    description:
      'Reads Meta first, so a wording Meta answered since the last look is already moved. 502 `whatsapp_connection_failed` when Meta cannot be reached.',
  })
  @ApiProblems(502)
  @ZodResponse({ status: 200, type: TemplateWordingsDto })
  list(): Promise<TemplateWordingsDto> {
    return this.wordings.list();
  }

  @AdminOnly()
  @Post()
  @ApiOperation({
    summary: 'Send a new wording of a template to Meta for approval',
    description:
      'The body uses `{key}` variables of that template. It is checked against the rules Meta applies by machine (400 `template_wording_invalid`, with the rule in the message) and sent as a UTILITY template of its own. What customers get does not change until Meta approves it; then it is used in place of the wording before it. One wording of a template and language waits at a time (409 `template_wording_waiting`).',
  })
  @ApiProblems(400, 403, 404, 409, 502)
  @ZodResponse({ status: 201, type: TemplateWordingDto })
  submit(@CurrentUser() staff: AuthUser, @Body() dto: SubmitWordingDto): Promise<TemplateWordingDto> {
    return this.wordings.submit(staff, dto);
  }

  @AdminOnly()
  @Put('in-use')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Choose what customers get for a template: an approved wording, or the original',
    description: '409 `template_wording_not_approved` for a wording Meta has not approved as a service message.',
  })
  @ApiProblems(400, 403, 404, 409)
  @ApiNoContentResponse()
  async use(@Body() dto: UseWordingDto): Promise<void> {
    await this.wordings.use(dto);
  }

  @AdminOnly()
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Remove a wording, here and on Meta',
    description: 'One that waits is taken back; one that was in use gives its place to the original.',
  })
  @ApiProblems(403, 404, 502)
  @ApiNoContentResponse()
  async withdraw(@Param('id') id: string): Promise<void> {
    await this.wordings.withdraw(id);
  }
}
