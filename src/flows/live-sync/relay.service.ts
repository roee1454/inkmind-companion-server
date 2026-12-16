import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import type { Subscription } from 'rxjs';
import { ChangeFeed } from '../../platform/live/change-feed.service.js';
import { ChangeLogService } from '../../platform/live/change-log.service.js';
import {
  cursorAfter,
  formatCursor,
  parseCursor,
  type Cursor,
} from '../../platform/live/cursor.rules.js';
import { EntityLoader } from './entity.loader.js';
import { latestPerEntity, type ServerFrame } from './protocol.rules.js';

/** One connected app, as the relay sees it. */
export interface LiveClient {
  send(frame: ServerFrame): void;
  /** Set once its catch-up is sent: from then on it gets every broadcast. */
  live: boolean;
}

/** Rows read per pass; a burst bigger than this is read in several passes. */
const BATCH = 500;
/** More missed rows than this and a reconnecting app loads everything again instead. */
const MAX_CATCH_UP = 2_000;
/** A wake is held this long so the writes of one action go out as one frame. */
const GATHER_MS = 40;

/**
 * Sends the change log to every connected app (BC-066). One queue runs everything in order: reading new
 * rows and broadcasting them, and the catch-up of an app that just said hello, so an app never gets a
 * change twice or misses one between its catch-up and the next broadcast.
 */
@Injectable()
export class RelayService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(RelayService.name);
  private readonly clients = new Set<LiveClient>();
  private head: Cursor = { tx: 0n, seq: 0n };
  private queue: Promise<void> = Promise.resolve();
  private pending: NodeJS.Timeout | null = null;
  private wakes: Subscription | null = null;

  constructor(
    private readonly log: ChangeLogService,
    private readonly feed: ChangeFeed,
    private readonly loader: EntityLoader,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.head = await this.log.head();
    this.wakes = this.feed.wakes.subscribe(() => this.schedule());
  }

  onModuleDestroy(): void {
    this.wakes?.unsubscribe();
    if (this.pending) clearTimeout(this.pending);
  }

  add(client: LiveClient): void {
    this.clients.add(client);
  }

  remove(client: LiveClient): void {
    this.clients.delete(client);
  }

  /** Catches a client up from its cursor, or tells it to load everything again, then makes it live. */
  hello(client: LiveClient, rawCursor?: string): Promise<void> {
    return this.enqueue(async () => {
      if (!this.clients.has(client)) return;
      const cursor = rawCursor ? parseCursor(rawCursor) : null;
      if (!cursor || !(await this.log.canCatchUp(cursor))) {
        client.send({ type: 'reset', cursor: formatCursor(this.head) });
      } else {
        const missed = (await this.log.readAfter(cursor, MAX_CATCH_UP + 1))
          // Rows past the relay's head go out with the next broadcast.
          .filter((r) => !cursorAfter(r.cursor, this.head));
        if (missed.length > MAX_CATCH_UP) {
          client.send({ type: 'reset', cursor: formatCursor(this.head) });
        } else if (missed.length) {
          client.send({
            type: 'changes',
            cursor: formatCursor(this.head),
            changes: await this.loader.load(latestPerEntity(missed)),
            sentAt: new Date().toISOString(),
          });
        }
      }
      client.send({ type: 'live', cursor: formatCursor(this.head) });
      client.live = true;
    });
  }

  /** Reads what is new and sends it now (tests use it instead of waiting for a wake). */
  flush(): Promise<void> {
    return this.enqueue(() => this.pass());
  }

  private schedule(): void {
    if (this.pending) return;
    this.pending = setTimeout(() => {
      this.pending = null;
      void this.flush();
    }, GATHER_MS);
    this.pending.unref();
  }

  private async pass(): Promise<void> {
    for (;;) {
      const rows = await this.log.readAfter(this.head, BATCH);
      if (!rows.length) return;
      this.head = rows[rows.length - 1].cursor;
      const live = [...this.clients].filter((c) => c.live);
      if (live.length) {
        const frame: ServerFrame = {
          type: 'changes',
          cursor: formatCursor(this.head),
          changes: await this.loader.load(latestPerEntity(rows)),
          sentAt: new Date().toISOString(),
        };
        for (const c of live) c.send(frame);
      }
      if (rows.length < BATCH) return;
    }
  }

  private enqueue(work: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(work).catch((e: unknown) => {
      this.logger.error(
        `live relay failed: ${e instanceof Error ? e.message : String(e)}`,
      );
    });
    return this.queue;
  }
}
