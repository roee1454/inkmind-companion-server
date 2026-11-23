import { Module } from '@nestjs/common';
import { ClosuresModule } from '../closures/closures.module.js';
import { AppointmentWriter } from './appointment.writer.js';
import { AvailabilityService } from './availability.service.js';
import { DepositLedgerService } from './deposit-ledger.service.js';
import { ProjectStageService } from './project-stage.service.js';

/** `GoogleBusyPort` is provided by the Google Calendar module, which is global. */
@Module({
  imports: [ClosuresModule],
  providers: [
    ProjectStageService,
    DepositLedgerService,
    AppointmentWriter,
    AvailabilityService,
  ],
  exports: [
    ProjectStageService,
    DepositLedgerService,
    AppointmentWriter,
    AvailabilityService,
  ],
})
export class SchedulingModule {}
