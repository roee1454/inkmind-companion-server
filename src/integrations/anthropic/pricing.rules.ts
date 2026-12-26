/** USD per million tokens. Claude's cache writes are the one-hour kind the bot uses (twice the input price). */
interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

const PRICES: Record<string, ModelPrice> = {
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 4 },
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.2,
  },
  // Google's price from 2027-01-01; until then it charges half, so the estimate errs high. Gemini caches by itself
  // and charges nothing more for the first write.
  'gemini-3.8-flash': { input: 1.5, output: 7.5, cacheRead: 0.15, cacheWrite: 1.5 },
};

export interface TokenUsage {
  /** Total input tokens, cached ones included (the AI SDK's `inputTokens`). */
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  cacheReadTokens: number | undefined;
  cacheWriteTokens: number | undefined;
}

/** What a call cost, in USD, or null for a model without a listed price. An estimate for the logs, not an invoice. */
export function estimateCostUsd(model: string, u: TokenUsage): number | null {
  const price = PRICES[model];
  if (!price) return null;
  const read = u.cacheReadTokens ?? 0;
  const write = u.cacheWriteTokens ?? 0;
  const fresh = Math.max((u.inputTokens ?? 0) - read - write, 0);
  return (
    (fresh * price.input +
      read * price.cacheRead +
      write * price.cacheWrite +
      (u.outputTokens ?? 0) * price.output) /
    1_000_000
  );
}

/** The price assumed for a model with no listed price when a budget is counted: Opus-level, so the ceiling errs early. */
const UNKNOWN_MODEL_PRICE: ModelPrice = { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 10 };

/** More than any of the bot's calls writes: they run at low or medium effort and are cut after 15 seconds. */
const MOST_OUTPUT_TOKENS = 8_000;

/** The most a call can cost, before it is made: no token is shorter than a byte, and all of them are written to the cache. */
export function mostUsd(model: string, promptBytes: number): number {
  return costForBudgetUsd(model, { inputTokens: promptBytes, cacheReadTokens: 0, cacheWriteTokens: promptBytes, outputTokens: MOST_OUTPUT_TOKENS });
}

/** What a call cost, never null: an unlisted model is priced high (for the spend ceiling). */
export function costForBudgetUsd(model: string, u: TokenUsage): number {
  const listed = estimateCostUsd(model, u);
  if (listed !== null) return listed;
  const p = UNKNOWN_MODEL_PRICE;
  const read = u.cacheReadTokens ?? 0;
  const write = u.cacheWriteTokens ?? 0;
  const fresh = Math.max((u.inputTokens ?? 0) - read - write, 0);
  return (fresh * p.input + read * p.cacheRead + write * p.cacheWrite + (u.outputTokens ?? 0) * p.output) / 1_000_000;
}
