import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env.schema.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { canCatchUp, type Cursor } from './cursor.rules.js';

/** One written row of a table the apps show. */
export interface ChangeRow {
  cursor: Cursor;
  entity: string;
  entityId: string;
  op: 'upsert' | 'delete';
}

const KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const PRUNE_EVERY_MS = 60 * 60 * 1000;

/**
 * Reads the change log the database triggers write (BC-066), in commit order, and prunes it. Only rows of
 * finished transactions are read: `txid < xmin` of the current snapshot means no transaction that could
 * still add a row below that point is running.
 */
@Injectable()
export class ChangeLogService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ChangeLogService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap(): void {
    if (this.config.get('NODE_ENV', { infer: true }) === 'test') return;
    this.timer = setInterval(() => {
      this.prune(new Date(Date.now() - KEEP_MS)).catch((e: unknown) =>
        this.logger.error(`pruning the change log failed: ${String(e)}`),
      );
    }, PRUNE_EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Rows after `after`, oldest first, at most `limit`. */
  async readAfter(after: Cursor, limit: number): Promise<ChangeRow[]> {
    const rows = await this.prisma.$queryRaw<
      {
        tx: string;
        seq: string;
        entity: string;
        entityId: string;
        op: string;
      }[]
    >`SELECT txid::text AS tx, seq::text AS seq, entity, "entityId", op
      FROM change_log
      WHERE (txid, seq) > (${after.tx.toString()}::xid8, ${after.seq})
        AND txid < pg_snapshot_xmin(pg_current_snapshot())
      ORDER BY txid, seq
      LIMIT ${limit}`;
    return rows.map((r) => ({
      cursor: { tx: BigInt(r.tx), seq: BigInt(r.seq) },
      entity: r.entity,
      entityId: r.entityId,
      op: r.op === 'delete' ? 'delete' : 'upsert',
    }));
  }

  /**
   * The newest finished row. With an empty log, a cursor below every row to come: transaction 0 and the
   * sequence's last value (so it does not look pruned).
   */
  async head(): Promise<Cursor> {
    const [row] = await this.prisma.$queryRaw<{ tx: string; seq: string }[]>`
      SELECT txid::text AS tx, seq::text AS seq FROM change_log
      WHERE txid < pg_snapshot_xmin(pg_current_snapshot())
      ORDER BY txid DESC, seq DESC LIMIT 1`;
    if (row) return { tx: BigInt(row.tx), seq: BigInt(row.seq) };
    return { tx: 0n, seq: (await this.bounds()).last };
  }

  /** Whether a client at `cursor` can catch up from the log, or has to load everything again. */
  async canCatchUp(cursor: Cursor): Promise<boolean> {
    const { lowest, last } = await this.bounds();
    return canCatchUp(cursor, lowest, last);
  }

  async prune(before: Date): Promise<number> {
    const { count } = await this.prisma.changeLog.deleteMany({
      where: { at: { lt: before } },
    });
    return count;
  }

  private async bounds(): Promise<{ lowest: bigint | null; last: bigint }> {
    const [b] = await this.prisma.$queryRaw<
      { lowest: string | null; last: string; called: boolean }[]
    >`SELECT (SELECT min(seq) FROM change_log)::text AS lowest,
             last_value::text AS last, is_called AS called
      FROM change_log_seq_seq`;
    return {
      lowest: b.lowest === null ? null : BigInt(b.lowest),
      // A fresh sequence reports 1 before its first value is taken.
      last: b.called ? BigInt(b.last) : 0n,
    };
  }
}
