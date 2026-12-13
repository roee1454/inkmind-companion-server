import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ClosuresModule } from '../../domain/closures/closures.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { PaymentsModule } from '../../domain/payments/payments.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { StaffModule } from '../../domain/staff/staff.module.js';
import { TimeBlocksModule } from '../../domain/time-blocks/time-blocks.module.js';
import { McpController } from './mcp.controller.js';
import { McpServerService } from './mcp-server.service.js';
import { McpTokenGuard } from './mcp-token.guard.js';
import { BookingsTools } from './tools/bookings.tools.js';
import { ConversationsTools } from './tools/conversations.tools.js';
import { CustomersTools } from './tools/customers.tools.js';
import { StudioTools } from './tools/studio.tools.js';

/** The MCP endpoint: studio data and actions for an MCP client, as the staff member who owns the access token. */
@Module({
  imports: [
    AppointmentsModule,
    ClosuresModule,
    ConversationsModule,
    CustomersModule,
    PaymentsModule,
    ProjectsModule,
    SettingsModule,
    StaffModule,
    TimeBlocksModule,
  ],
  controllers: [McpController],
  providers: [
    McpServerService,
    McpTokenGuard,
    BookingsTools,
    ConversationsTools,
    CustomersTools,
    StudioTools,
  ],
})
export class McpModule {}
