import { Module } from '@nestjs/common';
import { GoogleCalendarApiModule } from '../../integrations/google-calendar/google-calendar-api.module.js';
import { GoogleCredentialsService } from './google-calendar/google-credentials.service.js';
import { StaffGoogleCalendarController } from './google-calendar/google-calendar.controller.js';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';

@Module({
  imports: [GoogleCalendarApiModule],
  controllers: [StaffController, StaffGoogleCalendarController],
  providers: [StaffService, GoogleCredentialsService],
  exports: [StaffService, GoogleCredentialsService],
})
export class StaffModule {}
