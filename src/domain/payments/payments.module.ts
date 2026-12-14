import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { DepositLedgerService } from './deposit-ledger.service.js';
import { DepositService } from './deposit/deposit.service.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';

@Module({
  imports: [SettingsModule],
  controllers: [PaymentsController],
  providers: [PaymentsService, DepositLedgerService, DepositService],
  exports: [PaymentsService, DepositLedgerService, DepositService],
})
export class PaymentsModule {}
