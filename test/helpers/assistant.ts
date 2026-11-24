import type { AuthUser } from '../../src/platform/common/auth/auth-user.js';
import { AssistantActionsService } from '../../src/flows/assistant/assistant-actions.service.js';
import type { AssistantProposal } from '../../src/flows/assistant/assistant-tool.rules.js';
import { AssistantToolRegistry } from '../../src/flows/assistant/assistant-tool-registry.service.js';
import { WaitlistMatcherService } from '../../src/flows/assistant/waitlist-matcher.service.js';
import type { SessionBody, TestApp } from './test-app.js';

export const actorOf = (session: SessionBody): AuthUser => ({
  id: session.staff.id,
  role: session.staff.role as AuthUser['role'],
  name: session.staff.name,
  email: session.staff.email,
});

/** Calls assistant tools the way the model would, and keeps what the write tools proposed. */
export function assistantFor(t: TestApp, session: SessionBody) {
  const registry = t.app.get(AssistantToolRegistry);
  const actor = actorOf(session);
  const proposals: AssistantProposal[] = [];
  const tools = registry.build({ actor, proposals });
  return {
    actor,
    proposals,
    registry,
    actions: t.app.get(AssistantActionsService),
    matcher: t.app.get(WaitlistMatcherService),
    /** Runs one tool by name and returns its output. */
    async call(name: string, input: Record<string, unknown> = {}) {
      const tool = tools[name];
      if (!tool?.execute) throw new Error(`no such tool: ${name}`);
      // The SDK validates the model's arguments against the schema (applying defaults) before executing.
      const schema = tool.inputSchema as { parse?: (v: unknown) => unknown };
      const parsed = schema.parse ? schema.parse(input) : input;
      return (await tool.execute(parsed, {
        toolCallId: `call_${name}`,
        messages: [],
        context: {},
      })) as { status: string; message: string; data?: any };
    },
  };
}

export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A date `days` ahead at 12:00 (so DST never moves it to another day). */
export const inDays = (days: number): Date => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(12, 0, 0, 0);
  return d;
};

export const openAllWeek = (start = '09:00', end = '20:00') =>
  [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    startTime: start,
    endTime: end,
  }));
