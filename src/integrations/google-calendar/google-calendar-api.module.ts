import { Module } from '@nestjs/common';
import { GoogleCalendarApi } from './google-calendar.api.js';

@Module({ providers: [GoogleCalendarApi], exports: [GoogleCalendarApi] })
export class GoogleCalendarApiModule {}
