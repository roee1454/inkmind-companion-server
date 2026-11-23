import {
  impactCountSql,
  planDeleteImpact,
  policyOfDeleteAction,
  type RelationEdge,
  type RelationPolicy,
} from './relation-graph.rules.js';

const fk = (
  from: string,
  column: string,
  to: string,
  policy: RelationPolicy = 'nullify',
): RelationEdge => ({ from, column, to, policy });

// A trimmed-down copy of the real schema's foreign keys.
const edges: RelationEdge[] = [
  fk('conversations', 'customerId', 'customers', 'cascade'),
  fk('conversations', 'assignedStaffId', 'staff'),
  fk('messages', 'conversationId', 'conversations', 'cascade'),
  fk('messages', 'appointmentId', 'appointments'),
  fk('messages', 'senderStaffId', 'staff'),
  fk('appointments', 'customerId', 'customers', 'cascade'),
  fk('appointments', 'staffId', 'staff'),
  fk('deletion_log', 'actorId', 'staff'),
  fk('mcp_conversations', 'staffId', 'staff', 'cascade'),
  fk('mcp_messages', 'conversationId', 'mcp_conversations', 'cascade'),
  fk('mcp_actions', 'conversationId', 'mcp_conversations', 'cascade'),
  fk('mcp_actions', 'messageId', 'mcp_messages', 'cascade'),
];
const chain = (...steps: [string, string, string][]): RelationEdge[] =>
  steps.map(([from, column, to]) => fk(from, column, to, 'cascade'));

describe('policyOfDeleteAction', () => {
  it('maps the catalogue code of a foreign key to a policy', () => {
    expect(policyOfDeleteAction('c')).toBe('cascade');
    expect(policyOfDeleteAction('n')).toBe('nullify');
    expect(policyOfDeleteAction('r')).toBe('restrict');
    expect(policyOfDeleteAction('a')).toBe('restrict');
  });
});

describe('planDeleteImpact', () => {
  it('follows cascades through grandchildren and keeps the chain back to the root', () => {
    const plan = planDeleteImpact(edges, 'customers');
    const messages = plan.find((n) => n.table === 'messages');
    expect(messages?.policy).toBe('cascade');
    expect(
      messages?.paths.map((p) => p.map((e) => `${e.from}.${e.column}`)),
    ).toEqual([['messages.conversationId', 'conversations.customerId']]);
    expect(plan.find((n) => n.table === 'conversations')).toMatchObject({
      policy: 'cascade',
    });
  });

  it('drops nullify entries for tables that are cascade-deleted anyway', () => {
    // messages.appointmentId (nullify) is reachable via appointments, but messages are deleted by
    // the conversation cascade: listing them twice would only confuse.
    const plan = planDeleteImpact(edges, 'customers');
    expect(
      plan.filter((n) => n.table === 'messages').map((n) => n.policy),
    ).toEqual(['cascade']);
  });

  it('merges every path to the same table so shared descendants are counted once', () => {
    const actions = planDeleteImpact(edges, 'staff').find(
      (n) => n.table === 'mcp_actions',
    );
    expect(actions?.paths.map((p) => p.map((e) => e.column).join('>'))).toEqual(
      ['conversationId>staffId', 'messageId>conversationId>staffId'],
    );
    expect(impactCountSql(actions!)).toBe(
      'SELECT count(*)::int AS count FROM (' +
        'SELECT t0."id" FROM "mcp_actions" t0 JOIN "mcp_conversations" t1 ON t0."conversationId" = t1."id" WHERE t1."staffId" = $1 ' +
        'UNION ' +
        'SELECT t0."id" FROM "mcp_actions" t0 JOIN "mcp_messages" t1 ON t0."messageId" = t1."id" JOIN "mcp_conversations" t2 ON t1."conversationId" = t2."id" WHERE t2."staffId" = $1' +
        ') AS reached',
    );
  });

  it('separates what a staff delete removes from what it only unassigns', () => {
    const plan = planDeleteImpact(edges, 'staff', { ignore: ['deletion_log'] });
    const byPolicy = (policy: string) =>
      plan
        .filter((n) => n.policy === policy)
        .map((n) => n.table)
        .sort();
    expect(byPolicy('cascade')).toEqual([
      'mcp_actions',
      'mcp_conversations',
      'mcp_messages',
    ]);
    expect(byPolicy('nullify')).toEqual([
      'appointments',
      'conversations',
      'messages',
    ]);
  });

  it('keeps a restricting foreign key as a blocker', () => {
    const plan = planDeleteImpact(
      [
        fk('projects', 'customerId', 'customers', 'cascade'),
        fk('payments', 'projectId', 'projects', 'restrict'),
      ],
      'customers',
    );
    expect(plan.find((n) => n.table === 'payments')).toMatchObject({
      policy: 'restrict',
    });
  });

  it('stops at cycles and at the depth limit', () => {
    const cyclic = chain(['b', 'a', 'a'], ['a', 'b', 'b']);
    expect(planDeleteImpact(cyclic, 'a').map((n) => n.table)).toEqual([
      'b',
      'a',
    ]);

    const long = chain(
      ['l1', 'up', 'l0'],
      ['l2', 'up', 'l1'],
      ['l3', 'up', 'l2'],
    );
    expect(
      planDeleteImpact(long, 'l0', { maxDepth: 2 }).map((n) => n.table),
    ).toEqual(['l1', 'l2']);
  });
});

describe('impactCountSql', () => {
  it('counts a direct child with a single condition', () => {
    const [node] = planDeleteImpact(
      [fk('conversations', 'customerId', 'customers', 'cascade')],
      'customers',
    );
    expect(impactCountSql(node!)).toBe(
      'SELECT count(*)::int AS count FROM (SELECT t0."id" FROM "conversations" t0  WHERE t0."customerId" = $1) AS reached',
    );
  });

  it('refuses an identifier that is not a plain name', () => {
    const [node] = planDeleteImpact(
      [fk('x"; DROP TABLE y; --', 'c', 'customers', 'cascade')],
      'customers',
    );
    expect(() => impactCountSql(node!)).toThrow('Unsafe identifier');
  });
});
