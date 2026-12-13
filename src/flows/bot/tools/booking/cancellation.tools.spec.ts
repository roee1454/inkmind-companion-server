import { describe, expect, it, vi } from 'vitest';
import type { ToolFactoryContext } from '../bot-tool.tools.js';
import { buildCancellationTools } from './cancellation.tools.js';

const HOUR = 60 * 60 * 1000;

interface FakeAppointment {
  id: string;
  projectId: string;
  status: 'pending' | 'confirmed';
  startTime: Date;
  kind: 'session' | 'consultation';
  depositAmount: number | null;
  depositPaid: boolean;
  tattooDescription: string | null;
  staff: { name: string } | null;
}

const appointmentOf = (
  id: string,
  data: Partial<FakeAppointment> = {},
): FakeAppointment => ({
  id,
  projectId: `project_${id}`,
  status: 'confirmed',
  startTime: new Date(Date.now() + 100 * HOUR),
  kind: 'session',
  depositAmount: null,
  depositPaid: false,
  tattooDescription: null,
  staff: { name: 'דור' },
  ...data,
});

function makeCtx(opts: {
  appointments: FakeAppointment[];
  state: ToolFactoryContext['conversationState'];
  projectStage?: string;
}) {
  const cancelled: string[] = [];
  const escalations: unknown[][] = [];
  const transitions: { to: string; extra?: Record<string, unknown> }[] = [];
  let pendingAction: unknown = null;
  let lastInboundAt: Date | null = null;
  const ctx = {
    conversationId: 'conv1',
    customerId: 'cust1',
    customerLanguage: 'he',
    conversationState: opts.state,
    runtimeConfig: { cancellation: { cutoffHours: 48, summaryHebrew: '' } },
    services: {
      active: {
        activeAppointments: vi.fn(async () =>
          opts.appointments.filter((a) => !cancelled.includes(a.id)),
        ),
        cancel: vi.fn(async (a: { id: string }) => {
          cancelled.push(a.id);
        }),
      },
      studio: {
        project: vi.fn(async (id: string) => ({
          id,
          stage: opts.projectStage ?? 'booked',
        })),
      },
      conversations: {
        conversation: vi.fn(async () => ({ pendingAction })),
        lastInboundAt: vi.fn(async () => lastInboundAt),
      },
    },
    escalate: vi.fn(async (...args: unknown[]) => {
      escalations.push(args);
    }),
    setPendingAction: vi.fn(async (action: unknown) => {
      pendingAction = action;
    }),
    transitionState: vi.fn(
      async (to: string, o: { extra?: Record<string, unknown> }) => {
        transitions.push({ to, extra: o.extra });
        return { from: opts.state };
      },
    ),
    notifyStaff: vi.fn(async () => undefined),
    botTool: (
      _description: string,
      _schema: unknown,
      execute: (input: unknown) => Promise<unknown>,
    ) => ({ execute }),
  } as unknown as ToolFactoryContext;
  const tools = buildCancellationTools(ctx) as unknown as Record<
    string,
    { execute: (input: unknown) => Promise<{ status: string }> }
  >;
  return {
    tools,
    cancelled,
    escalations,
    transitions,
    customerAnswered: () => {
      lastInboundAt = new Date(Date.now() + 1000);
    },
  };
}

describe('cancellation tools', () => {
  it('a short-notice cancel hands staff the appointment the customer named', async () => {
    const own = appointmentOf('own', {
      startTime: new Date(Date.now() + 20 * HOUR),
    });
    const friend = appointmentOf('friend', {
      startTime: new Date(Date.now() + 26 * HOUR),
    });
    const { tools, escalations } = makeCtx({
      appointments: [own, friend],
      state: 'AWAITING_APPOINTMENT',
    });
    const result = await tools.request_cancel!.execute({
      appointmentId: 'friend',
      details: 'נועה לא תוכל להגיע',
    });
    expect(result.status).toBe('handoff');
    expect(escalations).toEqual([
      ['cancel_request', undefined, 'נועה לא תוכל להגיע', 'friend'],
    ]);
  });

  it('a reschedule request hands staff the appointment it is about', async () => {
    const { tools, escalations } = makeCtx({
      appointments: [appointmentOf('a'), appointmentOf('b')],
      state: 'AWAITING_APPOINTMENT',
    });
    expect(
      (
        await tools.request_reschedule!.execute({
          appointmentId: 'missing',
          details: 'שבוע אחרי',
        })
      ).status,
    ).toBe('error');
    await tools.request_reschedule!.execute({
      appointmentId: 'b',
      details: 'שבוע אחרי',
    });
    expect(escalations).toEqual([
      ['reschedule_request', undefined, 'שבוע אחרי', 'b'],
    ]);
  });

  it("releasing a friend's hold leaves the customer's own booking flow alone", async () => {
    const { tools, cancelled, transitions } = makeCtx({
      appointments: [
        appointmentOf('own', { status: 'pending' }),
        appointmentOf('friend', { status: 'pending' }),
      ],
      state: 'AWAIT_HEALTH_NOTICE',
    });
    await tools.request_cancel!.execute({ appointmentId: 'friend' });
    expect(cancelled).toEqual(['friend']);
    expect(transitions).toEqual([]);
  });

  it('cancelling the next session of a piece under way keeps the conversation on that piece', async () => {
    const next = appointmentOf('next', { projectId: 'sleeve' });
    const { tools, cancelled, transitions, customerAnswered } = makeCtx({
      appointments: [next],
      state: 'AWAITING_APPOINTMENT',
      projectStage: 'in_progress',
    });
    expect(
      (await tools.request_cancel!.execute({ appointmentId: 'next' })).status,
    ).toBe('confirmation_needed');
    customerAnswered();
    await tools.request_cancel!.execute({
      appointmentId: 'next',
      customerConfirmed: true,
    });
    expect(cancelled).toEqual(['next']);
    expect(transitions).toHaveLength(1);
    expect(transitions[0]).toMatchObject({
      to: 'PROJECT_IN_PROGRESS',
      extra: { activeProjectId: 'sleeve' },
    });
  });

  it('cancelling the only appointment of a one-off piece still closes the conversation', async () => {
    const { tools, transitions, customerAnswered } = makeCtx({
      appointments: [appointmentOf('only')],
      state: 'AWAITING_APPOINTMENT',
      projectStage: 'booked',
    });
    await tools.request_cancel!.execute({ appointmentId: 'only' });
    customerAnswered();
    await tools.request_cancel!.execute({
      appointmentId: 'only',
      customerConfirmed: true,
    });
    expect(transitions.map((t) => t.to)).toEqual(['COMPLETED']);
  });
});
