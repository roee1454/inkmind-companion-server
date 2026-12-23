import { z } from 'zod';

/** The most one round of live tests may cost (Roee, 2026-12-14); the database refuses a larger budget too. */
export const MAX_RUN_USD = 5;

const MICRO = 1_000_000;

/** Up, so a fraction is never free. */
export const toMicroUsd = (usd: number): number => Math.ceil(usd * MICRO);
export const toUsd = (micro: number): number => micro / MICRO;

export const startRunSchema = z.object({
  budgetUsd: z.number().min(0.01).max(MAX_RUN_USD).default(MAX_RUN_USD).describe(`The most this run may cost, in dollars (up to ${MAX_RUN_USD}).`),
});

export interface SimulationRunReport {
  id: string;
  /** open; spent (the budget is used up); stopped. */
  state: 'open' | 'spent' | 'stopped';
  budgetUsd: number;
  spentUsd: number;
  startedAt: string;
  endedAt: string | null;
}
