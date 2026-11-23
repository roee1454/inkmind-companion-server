import { Module } from '@nestjs/common';
import { OutboxRunner } from './outbox.runner.js';
import { OutboxService } from './outbox.service.js';

@Module({ providers: [OutboxService, OutboxRunner], exports: [OutboxService] })
export class OutboxModule {}
