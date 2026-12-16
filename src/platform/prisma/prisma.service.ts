import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, type Prisma } from '../../generated/prisma/client.js';
import type { Env } from '../config/env.schema.js';

/** Connections in the pool: the bot's turns, timers, webhooks and the apps share them. */
const POOL_MAX = 20;
/** How long a query waits for a free connection before it fails (pg's default is forever). */
const POOL_WAIT_MS = 15_000;

/** The client inside `prisma.$transaction(async (tx) => ...)`. */
export type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor(config: ConfigService<Env, true>) {
    super({
      adapter: new PrismaPg({
        connectionString: config.get('DATABASE_URL', { infer: true }),
        max: POOL_MAX,
        // G1: a query that can't get a connection fails after this long instead of waiting forever. A
        // transaction holds its connection while code in it may read outside it; with every connection held
        // that way, the waits never ended and every turn hung, with the health check still green.
        connectionTimeoutMillis: POOL_WAIT_MS,
        idleTimeoutMillis: 30_000,
      }),
      log: [{ emit: 'event', level: 'query' }],
    });
  }

  /**
   * Calls `listener` with the table name of every INSERT, UPDATE or DELETE the database ran, whoever
   * issued it (a service, a cascade, a raw query). Used to tell the apps which screens went stale.
   */
  onTableWrite(listener: (table: string) => void): void {
    const on = this.$on.bind(this) as unknown as (
      event: 'query',
      cb: (e: { query: string }) => void,
    ) => void;
    on('query', ({ query }) => {
      const m =
        /^\s*(?:INSERT INTO|UPDATE|DELETE FROM)\s+(?:"[^"]+"\.)?"([^"]+)"/i.exec(
          query,
        );
      if (m) listener(m[1]);
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
