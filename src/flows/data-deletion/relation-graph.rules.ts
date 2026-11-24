/**
 * Derives "what happens to everything else if I delete this row" from the database's own foreign
 * keys, so the delete preview can never drift from what Postgres actually does:
 * - cascade:  `ON DELETE CASCADE`, the referencing rows are deleted too (recursively).
 * - nullify:  `ON DELETE SET NULL`, the reference is unset and the row stays.
 * - restrict: `ON DELETE RESTRICT` or `NO ACTION`, the delete is refused.
 * Pure: the edges come from `RelationSchemaService`, which reads `pg_constraint`.
 */
export type RelationPolicy = 'cascade' | 'nullify' | 'restrict';

export interface RelationEdge {
  /** Table holding the foreign-key column. */
  from: string;
  column: string;
  /** Table the foreign key points at. */
  to: string;
  policy: RelationPolicy;
}

export interface ImpactNode {
  table: string;
  policy: RelationPolicy;
  /**
   * Every chain of foreign keys from a row of `table` back to the deleted row, nearest edge first,
   * e.g. messages of a deleted customer: messages.conversationId then conversations.customerId.
   * A row counts if any chain reaches the deleted id; counting through all of them at once counts a
   * row reachable twice only once.
   */
  paths: RelationEdge[][];
}

/** `pg_constraint.confdeltype`: a = no action, r = restrict, c = cascade, n = set null, d = set default. */
export function policyOfDeleteAction(code: string): RelationPolicy {
  if (code === 'c') return 'cascade';
  if (code === 'n' || code === 'd') return 'nullify';
  return 'restrict';
}

const pathKey = (path: RelationEdge[]): string =>
  path.map((e) => `${e.from}.${e.column}`).join('>');

/**
 * Walks cascade edges outward from `root` (depth-limited, cycle-safe) and collects every table the
 * delete touches. Nullify and restrict entries for a table that is also cascade-deleted are dropped:
 * those rows disappear anyway, listing them twice only confuses.
 */
export function planDeleteImpact(
  edges: RelationEdge[],
  root: string,
  options: { ignore?: string[]; maxDepth?: number } = {},
): ImpactNode[] {
  const ignore = new Set(options.ignore ?? []);
  const maxDepth = options.maxDepth ?? 4;
  const byKey = new Map<string, ImpactNode>();

  const add = (table: string, policy: RelationPolicy, path: RelationEdge[]) => {
    const key = `${table}:${policy}`;
    const node = byKey.get(key);
    if (!node) byKey.set(key, { table, policy, paths: [path] });
    else if (!node.paths.some((p) => pathKey(p) === pathKey(path)))
      node.paths.push(path);
  };

  const walk = (
    target: string,
    below: RelationEdge[],
    depth: number,
    ancestors: Set<string>,
  ) => {
    for (const edge of edges) {
      if (edge.to !== target || ignore.has(edge.from)) continue;
      const path = [edge, ...below];
      add(edge.from, edge.policy, path);
      if (
        edge.policy === 'cascade' &&
        depth < maxDepth &&
        !ancestors.has(edge.from)
      )
        walk(edge.from, path, depth + 1, new Set([...ancestors, edge.from]));
    }
  };
  walk(root, [], 1, new Set([root]));

  const cascaded = new Set(
    [...byKey.values()]
      .filter((n) => n.policy === 'cascade')
      .map((n) => n.table),
  );
  return [...byKey.values()]
    .filter((n) => n.policy === 'cascade' || !cascaded.has(n.table))
    .map((n) => ({
      ...n,
      paths: [...n.paths].sort((a, b) => pathKey(a).localeCompare(pathKey(b))),
    }));
}

const SAFE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const quote = (name: string): string => {
  if (!SAFE_NAME.test(name)) throw new Error(`Unsafe identifier "${name}"`);
  return `"${name}"`;
};

/**
 * SQL that counts the rows of an impact node reachable from the deleted row; `$1` is the deleted id.
 * Identifiers come from the catalogue and are validated before they are quoted.
 */
export function impactCountSql(node: ImpactNode): string {
  const selects = node.paths.map((path) => {
    const joins = path
      .slice(1)
      .map(
        (edge, i) =>
          `JOIN ${quote(edge.from)} t${i + 1} ON t${i}.${quote(path[i]!.column)} = t${i + 1}."id"`,
      )
      .join(' ');
    const last = path.length - 1;
    return `SELECT t0."id" FROM ${quote(node.table)} t0 ${joins} WHERE t${last}.${quote(path[last]!.column)} = $1`;
  });
  return `SELECT count(*)::int AS count FROM (${selects.join(' UNION ')}) AS reached`;
}
