import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import pg from 'pg';
import { Subject, type Observable } from 'rxjs';
import type { Env } from '../config/env.schema.js';

/** The net under NOTIFY: a lost notification (the listener reconnecting) is noticed this soon. */
const POLL_MS = 5_000;
const RECONNECT_MS = 2_000;

/**
 * Says when the change log may have new rows. One connection of its own (not from Prisma's pool) holds
 * `LISTEN change_log`; the triggers notify after each commit. A timer wakes readers too, in case a
 * notification was missed while the connection was down.
 */
@Injectable()
export class ChangeFeed implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ChangeFeed.name);
  private readonly wake = new Subject<void>();
  private client: pg.Client | null = null;
  private poll: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(private readonly config: ConfigService<Env, true>) {}

  get wakes(): Observable<void> {
    return this.wake.asObservable();
  }

  async onModuleInit(): Promise<void> {
    this.poll = setInterval(() => this.wake.next(), POLL_MS);
    this.poll.unref();
    await this.listen();
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    if (this.poll) clearInterval(this.poll);
    this.wake.complete();
    await this.client?.end().catch(() => undefined);
  }

  private async listen(): Promise<void> {
    if (this.closed) return;
    const client = new pg.Client({
      connectionString: this.config.get('DATABASE_URL', { infer: true }),
    });
    client.on('notification', () => this.wake.next());
    client.on('error', (e) => {
      this.logger.warn(`change feed connection lost: ${e.message}`);
      void client.end().catch(() => undefined);
      if (this.client === client) this.client = null;
      setTimeout(() => void this.listen(), RECONNECT_MS).unref();
    });
    try {
      await client.connect();
      await client.query('LISTEN change_log');
      this.client = client;
      // Rows may have been written while nobody listened.
      this.wake.next();
    } catch (e) {
      this.logger.warn(`change feed could not listen: ${String(e)}`);
      await client.end().catch(() => undefined);
      setTimeout(() => void this.listen(), RECONNECT_MS).unref();
    }
  }
}
