import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../../domain/appointments/appointments.module.js';
import { ClosuresModule } from '../../domain/closures/closures.module.js';
import { ConversationsModule } from '../../domain/conversations/conversations.module.js';
import { CustomersModule } from '../../domain/customers/customers.module.js';
import { FaqModule } from '../../domain/faq/faq.module.js';
import { NotificationsModule } from '../../domain/notifications/notifications.module.js';
import { PaymentsModule } from '../../domain/payments/payments.module.js';
import { ProjectsModule } from '../../domain/projects/projects.module.js';
import { SettingsModule } from '../../domain/settings/settings.module.js';
import { StaffModule } from '../../domain/staff/staff.module.js';
import { TimeBlocksModule } from '../../domain/time-blocks/time-blocks.module.js';
import { WaitlistModule } from '../../domain/waitlist/waitlist.module.js';
import { ViewsModule } from '../../domain/views/views.module.js';
import { McpController } from './mcp.controller.js';
import { McpServerService } from './mcp-server.service.js';
import { McpTokenGuard } from './mcp-token.guard.js';
import { AppointmentsTools } from './tools/appointments.tools.js';
import { CalendarTools } from './tools/calendar.tools.js';
import { ConversationsTools } from './tools/conversations.tools.js';
import { CustomersTools } from './tools/customers.tools.js';
import { MyWorkTools } from './tools/my-work.tools.js';
import { ProjectsTools } from './tools/projects.tools.js';
import { StudioTools } from './tools/studio.tools.js';

/** The MCP endpoint: studio data and actions for an MCP client, as the staff member who owns the access token. */
@Module({
  imports: [
    AppointmentsModule,
    ClosuresModule,
    ConversationsModule,
    CustomersModule,
    FaqModule,
    NotificationsModule,
    PaymentsModule,
    ProjectsModule,
    SettingsModule,
    StaffModule,
    TimeBlocksModule,
    ViewsModule,
    WaitlistModule,
  ],
  controllers: [McpController],
  providers: [
    McpServerService,
    McpTokenGuard,
    AppointmentsTools,
    CalendarTools,
    ConversationsTools,
    CustomersTools,
    MyWorkTools,
    ProjectsTools,
    StudioTools,
  ],
})
export class McpModule {}
