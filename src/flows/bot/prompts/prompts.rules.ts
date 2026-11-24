/**
 * System prompt assembly: re-exports the pieces under this folder. Every turn is the base prompt, the
 * state-specific block (or a handoff-restriction block when escalated), the persona and tone suffix and
 * the temporal reference block; none of it is stored in `messages`.
 *
 * Register: every instruction is written in informal second-person singular Hebrew, matching the persona
 * the prompt demands. The model imitates the register it reads at least as much as the one it is told to
 * use: rules written in formal plural ("שאלו", "קראו") made the bot sound like a government office.
 *
 * Length budget: the message-length rule lives in ONE place, rule 1 of <whatsapp_persona> in
 * base-prompt.rules.ts. Never add a second word count anywhere in this folder; two competing budgets made
 * the model pick the looser one.
 */

export * from './prompt-types.rules.js';
export * from './base-prompt.rules.js';
export * from './state-prompts.rules.js';
export * from './tool-explanations.rules.js';
export * from './temporal.rules.js';
export * from './build-system-prompt.rules.js';
