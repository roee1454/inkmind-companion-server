import { readFileSync } from 'node:fs';
import { parseExamples } from '../reply/wording/examples.rules.js';

// The engine's system prompts are Markdown files beside this one, so the studio's wording can be read and
// reviewed as text, not as strings in code. nest-cli.json copies them into dist with the build.

const read = (name: string): string => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8').trim();

/** The interpreter's instructions (English: the model reads English instructions best; the data is Hebrew). */
export const INTERPRETER_PROMPT = read('interpreter.md');

/** The catch-up reader's instructions: what was settled while staff answered (BC-084). */
export const CATCH_UP_PROMPT = read('catch-up.md');

/** The late reader's instructions: a customer who is late, and a new hour settled with staff (BC-187). */
export const LATE_PROMPT = read('late.md');

/** The phraser's instructions in Hebrew, with the examples every reply reads in place of `{{voice}}`. */
export const PHRASER_PROMPT = read('phraser.md').replace('{{voice}}', read('voice.md'));

/** The owner's examples by situation; a reply reads only its own (BC-184). */
export const PHRASER_EXAMPLES = parseExamples(read('examples.md'));

/** The translator's instructions: a final Hebrew reply into English for a customer who writes English (B-58). */
export const TRANSLATOR_PROMPT = read('translator.md');
