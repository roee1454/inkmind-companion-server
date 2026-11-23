import { Module } from '@nestjs/common';
import { WaitlistService } from './waitlist.service.js';

@Module({ providers: [WaitlistService], exports: [WaitlistService] })
export class WaitlistModule {}
