import { Module } from '@nestjs/common';
import { AppointmentWriter } from './appointment.writer.js';
import { DepositLedgerService } from './deposit-ledger.service.js';
import { ProjectStageService } from './project-stage.service.js';

@Module({
  providers: [ProjectStageService, DepositLedgerService, AppointmentWriter],
  exports: [ProjectStageService, DepositLedgerService, AppointmentWriter],
})
export class SchedulingModule {}
