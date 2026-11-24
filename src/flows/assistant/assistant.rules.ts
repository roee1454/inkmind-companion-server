export type JsonValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | JsonValue[]
  | { [key: string]: JsonValue };

export interface McpActionDiffRow {
  label: string;
  before: string;
  after: string;
}

export interface McpActionDiff {
  summary: string;
  rows: McpActionDiffRow[];
}

export interface McpToolCallSummary {
  toolName: string;
  args: Record<string, JsonValue>;
  status: 'success' | 'error' | 'pending_approval';
  summary: string;
  rowCount?: number;
  /** First 20 rows only: enough for "show data" without risking the column's size on a big list. */
  data?: JsonValue;
}
