import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { EventsService } from './events.service.js';

/** Writes inside a transaction show up before it commits; announcing a moment later lets the app read the committed state. */
const SETTLE_MS = 150;

/** Tables that only hold bookkeeping: nobody looks at them on a screen, and some are written on every request. */
const SILENT = new Set([
  '_prisma_migrations',
  'outbox_events',
  'state_transitions',
  'refresh_tokens',
  'login_codes',
  'access_tokens',
  'deletion_log',
  'whatsapp_error_log',
  'device_tokens',
]);

/** Turns every database write into a `data.changed {table}` event, one per table per burst. */
@Injectable()
export class TableChangesService implements OnModuleInit {
  private readonly pending = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly events: EventsService,
  ) {}

  onModuleInit(): void {
    this.prisma.onTableWrite((table) => {
      if (SILENT.has(table) || this.pending.has(table)) return;
      this.pending.add(table);
      setTimeout(() => {
        this.pending.delete(table);
        this.events.emit({ type: 'data.changed', table });
      }, SETTLE_MS).unref();
    });
  }
}
