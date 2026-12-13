import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import type { AuthUser } from '../../../platform/common/auth/auth-user.js';
import { CurrentUser } from '../../../platform/common/auth/current-user.decorator.js';
import { AdminOnly } from '../../../platform/common/auth/roles.decorator.js';
import { ApiProblems } from '../../../platform/common/http/api-problems.decorator.js';
import { MessageDto } from '../../../domain/conversations/conversations.dto.js';
import { AppointmentSummaryService } from './summary.service.js';
import { BookingActionsService } from '../appointment/booking-actions.service.js';
import {
  AppointmentSummaryResultDto,
  ConfirmCancellationDto,
  ConnectionStatusDto,
  OkDto,
  ResumeBotDto,
  SendMessageDto,
  SendTemplateDto,
  SetMediaCategoryDto,
  StartWithTemplateDto,
  StartWithTemplateResultDto,
  TemplatesDto,
} from './actions.dto.js';
import { ConversationActionsService } from './actions.service.js';
import { HealthDeclarationActionsService } from '../appointment/health-declaration-actions.service.js';
import { TemplateActionsService } from '../templates/template-actions.service.js';

const OK: OkDto = { ok: true };

/** What staff do to a conversation: reply, take over, hand back to the bot, and the one-click booking actions. */
@ApiTags('conversation-actions')
@ApiBearerAuth()
@ApiProblems(401, 404)
@Controller('conversations')
export class ConversationActionsController {
  constructor(
    private readonly actions: ConversationActionsService,
    private readonly booking: BookingActionsService,
    private readonly health: HealthDeclarationActionsService,
    private readonly summary: AppointmentSummaryService,
    private readonly templates: TemplateActionsService,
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

  @Post(':id/messages')
  @ApiOperation({
    summary:
      'Send a staff message (text or a file) and take the conversation over',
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
    description:
      'Optionally with an instruction only the bot sees, and optionally running a turn now (needs the 24-hour window open).',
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

  @Post(':id/reset-bot')
  @AdminOnly()
  @HttpCode(200)
  @ApiOperation({
    summary:
      "Start the bot's conversation with this customer over (state NEW, nothing collected)",
  })
  @ApiProblems(403)
  @ZodResponse({ status: 200, type: OkDto })
  async reset(@Param('id') id: string): Promise<OkDto> {
    await this.actions.resetBot(id);
    return OK;
  }

  @Get(':id/active-appointment')
  @ApiOperation({
    summary: 'The appointment behind the pricing and deposit cards',
    description:
      'What is being priced or approved, so staff never approves blind.',
  })
  @ZodResponse({ status: 200, type: AppointmentSummaryResultDto })
  activeAppointment(
    @Param('id') id: string,
  ): Promise<AppointmentSummaryResultDto> {
    return this.summary.appointmentSummary(id);
  }

  @Post(':id/deposit/confirm')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Confirm the deposit was received',
    description:
      'Records the deposit, confirms the appointment, sends the customer the booking summary and moves the conversation to AWAITING_APPOINTMENT.',
  })
  @ApiProblems(409, 502)
  @ZodResponse({ status: 200, type: OkDto })
  async confirmDeposit(@Param('id') id: string): Promise<OkDto> {
    await this.booking.confirmDeposit(id);
    return OK;
  }

  @Post(':id/receipt/reject')
  @HttpCode(200)
  @ApiOperation({
    summary: 'The payment screenshot was unreadable: ask for a new one',
  })
  @ApiProblems(409, 502)
  @ZodResponse({ status: 200, type: OkDto })
  async rejectReceipt(@Param('id') id: string): Promise<OkDto> {
    await this.booking.rejectReceipt(id);
    return OK;
  }

  @Post(':id/booking/confirm')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Confirm the appointment by hand and tell the customer',
  })
  @ZodResponse({ status: 200, type: OkDto })
  async confirmBooking(@Param('id') id: string): Promise<OkDto> {
    await this.booking.confirmBooking(id);
    return OK;
  }

  @Post(':id/cancellation/confirm')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Confirm a cancellation the customer asked for',
    description:
      'Cancels the appointment and tells the customer. Booking reopens (COLLECTING_INFO) unless the conversation is about another live booking of the customer, which keeps its step. Without `appointmentId`, the appointment the conversation is about.',
  })
  @ZodResponse({ status: 200, type: OkDto })
  async confirmCancellation(
    @Param('id') id: string,
    @Body() dto: ConfirmCancellationDto,
  ): Promise<OkDto> {
    await this.booking.confirmCancellation(id, dto.appointmentId);
    return OK;
  }

  @Post(':id/health-declaration/confirm')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Confirm the health declaration',
    description:
      'A booking without a deposit (a free sketch, a session quoted with deposit 0) is booked; anything else goes on to the deposit step. 404 when the conversation has no appointment to act on.',
  })
  @ZodResponse({ status: 200, type: OkDto })
  async confirmHealth(@Param('id') id: string): Promise<OkDto> {
    await this.health.confirmHealthDeclaration(id);
    return OK;
  }

  @Post(':id/health-declaration/resend')
  @HttpCode(200)
  @ApiOperation({ summary: 'Send the health declaration link again' })
  @ApiProblems(409)
  @ZodResponse({ status: 200, type: OkDto })
  async resendHealth(@Param('id') id: string): Promise<OkDto> {
    await this.health.resendHealthDeclarationLink(id);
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
    await this.summary.setMediaCategory(messageId, dto.category);
    return OK;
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
