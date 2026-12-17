/**
 * What Groq allows and charges for Whisper Large v3 Turbo. Groq has no billing or usage API, so these numbers turn the
 * stored voice-note lengths into an estimate. Source: console.groq.com/docs/rate-limits and the model page, read
 * 2026-12-17; the account's own limits page in the Groq console is the final word.
 */
export const GROQ_FREE_LIMITS = {
  /** Audio seconds per hour (ASH). */
  audioSecondsPerHour: 1_800,
  /** Audio seconds per day (ASD). */
  audioSecondsPerDay: 7_200,
  /** Requests per day (RPD). */
  requestsPerDay: 100,
} as const;

/** USD per hour of audio. */
export const GROQ_WHISPER_USD_PER_HOUR = 0.04;
