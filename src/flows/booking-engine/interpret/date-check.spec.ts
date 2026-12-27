import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import type { ModelProvider } from '../../../integrations/anthropic/model-provider.client.js';
import type { SlotService } from '../slots/slot.service.js';
import { DateCheckService, type DateScope } from './date-check.service.js';
import type { InterpreterContext } from './interpretation.rules.js';
import { InterpreterService } from './interpreter.service.js';

const saidAt = new Date(2026, 11, 23, 15, 0); // Wednesday
const scope: DateScope = { artists: [{ id: 'a', name: 'רואי' }, { id: 'b', name: 'נועה' }], staffId: null, durationMinutes: 120, customerId: 'c', saidAt };

function checker(free: Date[] = [], reason = 'full') {
  const freeOnDaysAmong = vi.fn().mockResolvedValue(free);
  const whyNoneOn = vi.fn().mockResolvedValue({ reason });
  return { service: new DateCheckService({ freeOnDaysAmong, whyNoneOn } as unknown as SlotService), freeOnDaysAmong };
}

describe('check_dates', () => {
  const thursday = { slot: '2026-12-31', weekday: 'Thursday' as const, dayOfMonth: null, artist: null };

  it('refuses days that are wrong and says why, without reading the calendar', async () => {
    const { service, freeOnDaysAmong } = checker();
    expect(await service.check(scope, { ...thursday, slot: '2026-12-30' })).toMatchObject({ ok: false, problem: expect.stringContaining('Wednesday') });
    expect(await service.check(scope, { ...thursday, slot: '2025-12-31' })).toMatchObject({ ok: false, problem: expect.stringContaining('before today') });
    expect(freeOnDaysAmong).not.toHaveBeenCalled();
  });

  it('BC-162: reads "ב15" in the customer\'s message as the hour, not the 15th', async () => {
    const { service } = checker();
    const sunday = { slot: '2027-01-15', weekday: null, dayOfMonth: 15, artist: null };
    expect(await service.check({ ...scope, said: 'אז ראשון ב15' }, sunday)).toMatchObject({ ok: false, problem: expect.stringContaining('that is the hour') });
    expect(await service.check({ ...scope, said: 'אז ראשון ב15' }, { ...sunday, slot: '2026-12-27 15:00' })).toMatchObject({ ok: true });
  });

  it('gives the weekday and the free days of the chosen artist', async () => {
    const { service, freeOnDaysAmong } = checker([new Date(2026, 11, 31, 12, 0), new Date(2026, 11, 31, 14, 0)]);
    expect(await service.check(scope, { ...thursday, artist: 'נועה' })).toMatchObject({ ok: true, days: ['2026-12-31 Thursday'], freeTimes: ['12:00', '14:00'], whyNot: null });
    expect(freeOnDaysAmong.mock.calls[0]![0]).toEqual(['b']);
  });

  it('says why a day has nothing free', async () => {
    const { service } = checker([], 'closed');
    expect(await service.check(scope, thursday)).toMatchObject({ ok: true, freeDays: [], whyNot: 'closed' });
  });

  it('lets the interpreter correct a refused date before it answers', async () => {
    const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };
    const call = (day: string) => ({
      content: [{ type: 'tool-call' as const, toolCallId: day, toolName: 'check_dates', input: JSON.stringify({ ...thursday, slot: day }) }],
      finishReason: { unified: 'tool-calls' as const, raw: undefined },
      usage,
      warnings: [],
    });
    const answer = {
      intent: 'propose_slot', confidence: 'high', kind: null, artist: null, option: null, description: null, placement: null, size: null, bigPiece: false,
      slotText: thursday.slot, availability: null, question: null, faq: null, otherFaqs: [], otherQuestion: null,
      participant: null, withSelf: false, gender: null, style: null, source: null,
    };
    const replies = [call('2026-12-30'), call('2026-12-31'), { content: [{ type: 'text' as const, text: JSON.stringify(answer) }], finishReason: { unified: 'stop' as const, raw: undefined }, usage, warnings: [] }];
    const seen: string[] = [];
    const model = new MockLanguageModelV4({
      doGenerate: async (options) => {
        seen.push(JSON.stringify(options.prompt));
        return replies.shift()!;
      },
    });
    const interpreter = new InterpreterService({ interpreter: () => model } as unknown as ModelProvider);
    const ctx: InterpreterContext = { base: '', studioContext: null, now: '', calendar: [], waitingFor: '', options: [], request: [], appointments: [], status: [], artists: [], faqs: [], conversation: [], attachments: 0 };
    const reading = await interpreter.interpret('חמישי בשבוע הבא', ctx, { check_dates: checker().service.tool(scope) });
    expect(reading.slotText).toBe('2026-12-31');
    expect(seen[1]).toContain('is a Wednesday');
    expect(seen[2]).toContain('freeDays');
    expect(seen).toHaveLength(3);
  });
});
