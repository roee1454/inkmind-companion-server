import { Module } from '@nestjs/common';
import { HebcalClient } from './hebcal.client.js';

@Module({ providers: [HebcalClient], exports: [HebcalClient] })
export class HebcalModule {}
