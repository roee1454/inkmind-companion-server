import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { BookingRequestsModule } from '../../domain/booking-requests/booking-requests.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { PaymentsModule } from '../../domain/payments/payments.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { WaitlistModule } from '../../domain/waitlist/waitlist.module.js';
import { BookingEngineService } from './booking-engine.service.js';
import { TimerScheduler } from './timers/scheduler.service.js';
import { BookingTimerQueue } from './timers/timer.queue.js';
import { BookingTimerWorker } from './timers/timer.worker.js';

/** The new bot engine of docs/bot-spec. Runs only where `Settings.botEngine` is `machines`. */
@Module({
  imports: [
    AppointmentsModule,
    BookingRequestsModule,
    ConversationsModule,
    CustomersModule,
    PaymentsModule,
    SettingsModule,
    WaitlistModule,
  ],
  providers: [BookingEngineService, TimerScheduler, BookingTimerQueue, BookingTimerWorker],
  exports: [BookingEngineService],
})
export class BookingEngineModule {}
