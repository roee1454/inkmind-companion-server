import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import {
  policyOfDeleteAction,
  type RelationEdge,
} from './relation-graph.rules.js';

interface ForeignKeyRow {
  from_table: string;
  column_name: string;
  to_table: string;
  delete_action: string;
}

/** Reads the foreign keys of the schema from the database catalogue (single-column keys only). */
@Injectable()
export class RelationSchemaService {
  private edges: Promise<RelationEdge[]> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Loaded once: the schema does not change while the server runs. */
  load(): Promise<RelationEdge[]> {
    this.edges ??= this.read();
    return this.edges;
  }

  private async read(): Promise<RelationEdge[]> {
    const rows = await this.prisma.$queryRaw<ForeignKeyRow[]>`
      SELECT src.relname AS from_table,
             att.attname AS column_name,
             dst.relname AS to_table,
             con.confdeltype::text AS delete_action
      FROM pg_constraint con
      JOIN pg_class src ON src.oid = con.conrelid
      JOIN pg_class dst ON dst.oid = con.confrelid
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = con.conkey[1]
      WHERE con.contype = 'f'
        AND array_length(con.conkey, 1) = 1
        AND con.connamespace = 'public'::regnamespace`;
    return rows.map((row) => ({
      from: row.from_table,
      column: row.column_name,
      to: row.to_table,
      policy: policyOfDeleteAction(row.delete_action),
    }));
  }
}
