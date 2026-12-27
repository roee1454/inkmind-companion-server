import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PHRASER_EXAMPLES, PHRASER_PROMPT } from '../../prompts/prompts.loader.js';
import { claimsCancelled, tidyPhrasing } from '../guard.rules.js';
import { examplesFor, parseExamples, SITUATIONS, type Situation } from './examples.rules.js';

const file = readFileSync(new URL('../../prompts/examples.md', import.meta.url), 'utf8');
const said = (chat: string) => chat.split('\n').flatMap((line) => (line.startsWith('אתה: ') ? [line.slice('אתה: '.length)] : []));
const cancelled = (chats: readonly string[]) => chats.flatMap(said).some((line) => claimsCancelled(line));

describe('the examples of a reply (BC-184)', () => {
  it('has at least three conversations for every situation', () => {
    for (const situation of Object.keys(SITUATIONS) as Situation[]) expect(PHRASER_EXAMPLES[situation].length, situation).toBeGreaterThanOrEqual(3);
  });

  it('gives a reply only the situations of its goals, each once', () => {
    expect(examplesFor(['hold_on'], PHRASER_EXAMPLES)).toEqual(PHRASER_EXAMPLES.one_moment);
    expect(examplesFor(['slot_taken', 'day_full', 'hold_on'], PHRASER_EXAMPLES)).toEqual([...PHRASER_EXAMPLES.slot_taken, ...PHRASER_EXAMPLES.one_moment]);
  });

  it('leaves a goal of no situation to the guide', () => {
    expect(examplesFor(['waitlist_joined', 'thanks'], PHRASER_EXAMPLES)).toEqual([]);
  });

  it('shows "it is expensive" only when the reply also asks whether to set an appointment', () => {
    expect(examplesFor(['haggle'], PHRASER_EXAMPLES)).toEqual([]);
    expect(examplesFor(['haggle', 'ask_to_book'], PHRASER_EXAMPLES)).toEqual(PHRASER_EXAMPLES.too_expensive);
  });

  it('says that an appointment was cancelled only where a reply may say it', () => {
    expect((Object.keys(SITUATIONS) as Situation[]).filter((s) => cancelled(PHRASER_EXAMPLES[s]))).toEqual(['cancel']);
  });

  it('is written the way the bot sends: the code that tidies a reply changes nothing in it', () => {
    const lines = [...Object.values(PHRASER_EXAMPLES).flat(), ...(PHRASER_PROMPT.match(/<chat>[\s\S]*?<\/chat>/gu) ?? [])].flatMap(said);
    expect(lines.length).toBeGreaterThan(78);
    expect(lines.filter((line) => tidyPhrasing(line) !== line)).toEqual([]);
  });

  it('refuses a file with an unknown situation or without one of them', () => {
    expect(() => parseExamples(`${file}\n## nothing: כלום\n<chat>\nלקוח: היי\n</chat>\n`)).toThrow('unknown situation "nothing"');
    expect(() => parseExamples(file.replace(/## cancel:[\s\S]*?(?=## )/u, ''))).toThrow('no examples for cancel');
  });
});
