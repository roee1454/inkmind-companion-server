import { MockLanguageModelV4 } from 'ai/test';
import type { LanguageModel } from 'ai';

export type ScriptStep =
  | { text: string }
  | { toolCalls: { toolName: string; input: Record<string, unknown> }[] };

const usage = () => ({
  inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 5, text: 5, reasoning: 0 },
});

/** The phraser answers JSON ({message, needsStaff, staffQuestion}); a test that scripts plain text means the message. */
function asPhraserJson(text: string): string {
  return text.trim().startsWith('{') ? text : JSON.stringify({ message: text, needsStaff: false, staffQuestion: null });
}

/**
 * The language model without Anthropic: answers from a script, one step per model call, and records what it
 * was asked (system prompts, tools offered, history).
 */
export class ScriptedModels {
  private steps: ScriptStep[] = [];
  model: MockLanguageModelV4 | null = null;
  /** When set, the next model call fails with this error. */
  failWith: Error | null = null;

  script(...steps: ScriptStep[]): void {
    this.steps = steps;
    let call = 0;
    this.model = new MockLanguageModelV4({
      doGenerate: async () => {
        if (this.failWith) throw this.failWith;
        const step = this.steps[call++] ?? { text: '' };
        if ('toolCalls' in step) {
          return {
            content: step.toolCalls.map((c, i) => ({
              type: 'tool-call' as const,
              toolCallId: `call_${call}_${i}`,
              toolName: c.toolName,
              input: JSON.stringify(c.input),
            })),
            finishReason: { unified: 'tool-calls' as const, raw: undefined },
            usage: usage(),
            warnings: [],
          };
        }
        return {
          content: [{ type: 'text' as const, text: step.text }],
          finishReason: { unified: 'stop' as const, raw: undefined },
          usage: usage(),
          warnings: [],
        };
      },
    });
  }

  /** What the cheap router model answers in tests: `complex`, so the scripted main model does the turn. */
  routerAnswer: 'simple' | 'complex' = 'complex';

  router = (): LanguageModel =>
    new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text' as const, text: this.routerAnswer }],
        finishReason: { unified: 'stop' as const, raw: undefined },
        usage: usage(),
        warnings: [],
      }),
    });

  /** What the booking engine's interpreter answers, one object per call, in order. */
  interpretations: object[] = [];

  interpreter = (): LanguageModel =>
    new MockLanguageModelV4({
      doGenerate: async () => ({
        content: [{ type: 'text' as const, text: JSON.stringify(this.interpretations.shift() ?? {}) }],
        finishReason: { unified: 'stop' as const, raw: undefined },
        usage: usage(),
        warnings: [],
      }),
    });

  /** What the booking engine's phraser writes, one text per call, in order. */
  phrasings: string[] = [];
  /** What the phraser was asked to say, one prompt per call, as text (the facts it may use are in it). */
  phraserPrompts: string[] = [];

  phraser = (): LanguageModel =>
    new MockLanguageModelV4({
      doGenerate: async (options) => {
        this.phraserPrompts.push(JSON.stringify(options.prompt));
        return {
        content: [{ type: 'text' as const, text: asPhraserJson(this.phrasings.shift() ?? 'בסדר') }],
        finishReason: { unified: 'stop' as const, raw: undefined },
        usage: usage(),
        warnings: [],
        };
      },
    });

  instance = (): LanguageModel => {
    if (!this.model) throw new Error('no model script set for this test');
    return this.model;
  };

  get calls(): MockLanguageModelV4['doGenerateCalls'] {
    return this.model?.doGenerateCalls ?? [];
  }

  reset(): void {
    this.steps = [];
    this.model = null;
    this.failWith = null;
    this.routerAnswer = 'complex';
    this.interpretations = [];
    this.phrasings = [];
    this.phraserPrompts = [];
  }
}
