import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { BookingRequestsModule } from '../../domain/booking-requests/booking-requests.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { PaymentsModule } from '../../domain/payments/payments.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { BookingEngineService } from './booking-engine.service.js';

/** The new bot engine of docs/bot-spec. Runs only where `Settings.botEngine` is `machines`. */
@Module({
  imports: [AppointmentsModule, BookingRequestsModule, CustomersModule, PaymentsModule, SettingsModule],
  providers: [BookingEngineService],
  exports: [BookingEngineService],
})
export class BookingEngineModule {}
