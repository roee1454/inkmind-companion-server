import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ZodResponse } from 'nestjs-zod';
import { ApiProblems } from '../../platform/common/http/api-problems.decorator.js';
import { SendPriceQuoteDto } from './appointment-actions.dto.js';
import { OkDto } from './conversation-actions.dto.js';
import { BookingActionsService } from './booking-actions.service.js';
import { QuoteActionsService } from './quote-actions.service.js';

/** Appointment steps that talk to the customer. */
@ApiTags('appointments')
@ApiBearerAuth()
@ApiProblems(401, 404)
@Controller('appointments')
export class AppointmentActionsController {
  constructor(
    private readonly quotes: QuoteActionsService,
    private readonly booking: BookingActionsService,
  ) {}

  @Post(':id/price-quote')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Price an appointment and send the customer the quote',
    description:
      'Saves the price, deposit and optional new slot, sends the quote on WhatsApp, records it on the project and moves the conversation to the next step. Nothing is saved or sent when a check fails.',
  })
  @ApiProblems(400, 409, 502)
  @ZodResponse({ status: 200, type: OkDto })
  async priceQuote(
    @Param('id') id: string,
    @Body() dto: SendPriceQuoteDto,
  ): Promise<OkDto> {
    await this.quotes.sendPriceQuote(id, dto);
    return { ok: true };
  }

  @Post(':id/confirm-slot')
  @HttpCode(200)
  @ApiOperation({
    summary:
      'Lock the slot by hand: confirm the appointment and move the waiting conversation on',
  })
  @ZodResponse({ status: 200, type: OkDto })
  async confirmSlot(@Param('id') id: string): Promise<OkDto> {
    await this.booking.confirmSlot(id);
    return { ok: true };
  }
}
