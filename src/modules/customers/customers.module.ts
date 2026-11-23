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

@Module({
  imports: [SettingsModule, ProjectsModule, PaymentsModule, ConversationsModule],
  controllers: [CustomersController],
  providers: [
    CustomerRepository,
    CustomersService,
    CustomerLifecycleService,
    CustomerOverviewService,
  ],
  exports: [CustomersService, CustomerLifecycleService, CustomerRepository],
})
export class CustomersModule {}
