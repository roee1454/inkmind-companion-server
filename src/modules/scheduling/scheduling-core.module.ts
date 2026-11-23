import { Module } from '@nestjs/common';
import { WaitlistModule } from '../../domain/waitlist/waitlist.module.js';
import { AppointmentWriter } from '../appointments/appointment.writer.js';
import { DepositLedgerService } from '../payments/deposit-ledger.service.js';
import { ProjectStageService } from '../projects/project-stage.service.js';

/**
 * The write rules that appointments, projects and payments share. They live here, not in one of
 * those modules, because each of the three needs the other two's rules and Nest modules cannot
 * import each other in a circle.
 */
@Module({
  imports: [WaitlistModule],
  providers: [ProjectStageService, DepositLedgerService, AppointmentWriter],
  exports: [ProjectStageService, DepositLedgerService, AppointmentWriter],
})
export class SchedulingCoreModule {}
