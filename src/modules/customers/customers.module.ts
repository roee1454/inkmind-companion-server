import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { SettingsModule } from '../settings/settings.module.js';
import { CustomerLifecycleService } from './customer-lifecycle.service.js';
import { CustomerOverviewService } from './customer-overview.service.js';
import { CustomerRepository } from './customer.repository.js';
import { CustomersController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';
import { LeadsController } from './leads.controller.js';
import { LeadsService } from './leads.service.js';

@Module({
  imports: [SettingsModule, ProjectsModule, PaymentsModule, ConversationsModule],
  controllers: [CustomersController, LeadsController],
  providers: [
    CustomerRepository,
    CustomersService,
    CustomerLifecycleService,
    CustomerOverviewService,
    LeadsService,
  ],
  exports: [
    CustomersService,
    CustomerLifecycleService,
    CustomerRepository,
    LeadsService,
  ],
})
export class CustomersModule {}
