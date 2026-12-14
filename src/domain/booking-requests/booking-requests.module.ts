import { Module } from '@nestjs/common';
import { BookingRequestsService } from './booking-requests.service.js';

@Module({ providers: [BookingRequestsService], exports: [BookingRequestsService] })
export class BookingRequestsModule {}
