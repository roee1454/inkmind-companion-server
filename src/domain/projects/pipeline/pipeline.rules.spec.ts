import { buildPipeline, type PipelineInput } from './pipeline.rules.js';

const now = new Date('2026-09-25T12:00:00Z');
const admin = { id: 'owner1', role: 'owner' };

function input(overrides: Partial<PipelineInput> = {}): PipelineInput {
  return {
    projects: [
      {
        id: 'p1',
        customer: 'c1',
        title: 'שרוול',
        stage: 'in_progress',
        stageChangedAt: '2026-09-20T10:00:00Z',
        primaryStaff: 'artist1',
        quoteMin: 4500,
        quoteMax: 6000,
        estimatedSessions: 3,
        lostReason: null,
        lostNote: null,
      },
      {
        id: 'p2',
        customer: 'c2',
        title: 'ורד',
        stage: 'lost',
        stageChangedAt: '2026-09-01T10:00:00Z',
        primaryStaff: null,
        quoteMin: null,
        quoteMax: null,
        estimatedSessions: null,
        lostReason: 'price',
        lostNote: 'יקר',
      },
    ],
    customers: [
      {
        id: 'c1',
        name: 'דנה',
        phone: '+972521111111',
        source: 'instagram',
        updatedAt: '2026-09-20T10:00:00Z',
      },
      {
        id: 'c2',
        name: 'יוסי',
        phone: '+972522222222',
        source: null,
        updatedAt: '2026-09-02T10:00:00Z',
      },
      {
        id: 'c3',
        name: null,
        phone: '+972523333333',
        source: 'whatsapp',
        updatedAt: '2026-09-24T10:00:00Z',
      },
    ],
    conversations: [
      { id: 'conv1', customer: 'c1', assignedStaff: 'artist1' },
      { id: 'conv3', customer: 'c3', assignedStaff: 'artist2' },
    ],
    appointments: [
      {
        id: 'a1',
        project: 'p1',
        staff: 'artist1',
        kind: 'session',
        status: 'completed',
        startTime: '2026-09-10T10:00:00Z',
        finalPrice: 2000,
        chargeWaived: false,
      },
      {
        id: 'a2',
        project: 'p1',
        staff: 'artist1',
        kind: 'session',
        status: 'confirmed',
        startTime: '2026-10-20T10:00:00Z',
        finalPrice: null,
        chargeWaived: false,
      },
      {
        id: 'a3',
        project: 'p1',
        staff: 'artist1',
        kind: 'session',
        status: 'confirmed',
        startTime: '2026-10-05T10:00:00Z',
        finalPrice: null,
        chargeWaived: false,
      },
    ],
    payments: [
      {
        id: 'pay1',
        project: 'p1',
        appointmentId: 'a1',
        kind: 'deposit',
        method: 'bit',
        amount: 500,
        status: 'verified',
        receivedAt: null,
      },
    ],
    staffNames: { artist1: 'נועה' },
    ...overrides,
  };
}

describe('buildPipeline', () => {
  it('describes each project: customer, stage, artist, next appointment and balance', () => {
    const { projects } = buildPipeline(input(), admin, now);

    expect(projects[0]).toEqual({
      projectId: 'p1',
      title: 'שרוול',
      stage: 'in_progress',
      stageChangedAt: '2026-09-20T10:00:00Z',
      customerId: 'c1',
      customerName: 'דנה',
      customerPhone: '+972521111111',
      source: 'instagram',
      conversationId: 'conv1',
      staffId: 'artist1',
      staffName: 'נועה',
      quoteMin: 4500,
      quoteMax: 6000,
      nextAppointmentAt: '2026-10-05T10:00:00Z',
      awaitingClose: null,
      sessionsDone: 1,
      estimatedSessions: 3,
      lastSessionAt: '2026-09-10T10:00:00Z',
      lostReason: null,
      lostNote: null,
      due: 1500,
      credit: 0,
    });
    expect(projects[1]).toMatchObject({
      projectId: 'p2',
      stage: 'lost',
      lostReason: 'price',
      conversationId: null,
      nextAppointmentAt: null,
    });
  });

  describe('awaitingClose', () => {
    const started: PipelineInput['appointments'][number] = {
      id: 'a9',
      project: 'p1',
      staff: 'artist1',
      kind: 'session',
      status: 'confirmed',
      startTime: '2026-09-25T09:00:00Z',
      finalPrice: null,
      chargeWaived: false,
    };
    const withStarted = (
      over: Partial<PipelineInput['appointments'][number]> = {},
    ) =>
      input({
        appointments: [...input().appointments, { ...started, ...over }],
      });
    const awaiting = (inp: PipelineInput, viewer = admin) =>
      buildPipeline(inp, viewer, now).projects[0].awaitingClose;

    it('flags a confirmed session that has started, from the moment it starts', () => {
      expect(awaiting(withStarted())).toEqual({
        appointmentId: 'a9',
        kind: 'session',
        startTime: '2026-09-25T09:00:00Z',
        sessionNumber: 2,
      });
      expect(
        awaiting(withStarted({ startTime: '2026-09-25T12:00:00Z' })),
      ).toMatchObject({
        appointmentId: 'a9',
      });
    });

    it('ignores what is ahead, closed, cancelled, unconfirmed or a consultation', () => {
      expect(
        awaiting(withStarted({ startTime: '2026-09-25T12:00:01Z' })),
      ).toBeNull();
      for (const status of [
        'completed',
        'cancelled',
        'pending',
        'no_show',
      ] as const)
        expect(awaiting(withStarted({ status }))).toBeNull();
      expect(awaiting(withStarted({ kind: 'consultation' }))).toBeNull();
    });

    it('offers a touch-up without a session number and the oldest one first', () => {
      const both = input({
        appointments: [
          ...input().appointments,
          { ...started, id: 'late', startTime: '2026-09-25T11:00:00Z' },
          {
            ...started,
            id: 'early',
            kind: 'touch_up',
            startTime: '2026-09-24T09:00:00Z',
          },
        ],
      });
      expect(awaiting(both)).toMatchObject({
        appointmentId: 'early',
        kind: 'touch_up',
        sessionNumber: null,
      });
    });

    it("hides another artist's session from an artist, as closing it would be refused", () => {
      const theirs = withStarted({ staff: 'artist2' });
      expect(awaiting(theirs, { id: 'artist1', role: 'staff' })).toBeNull();
      expect(awaiting(theirs, admin)).not.toBeNull();
      expect(
        awaiting(withStarted({ staff: null }), {
          id: 'artist1',
          role: 'staff',
        }),
      ).not.toBeNull();
    });
  });

  it('lists customers who never asked to book separately', () => {
    expect(buildPipeline(input(), admin, now).leadsWithoutProject).toEqual([
      {
        customerId: 'c3',
        name: null,
        phone: '+972523333333',
        source: 'whatsapp',
        conversationId: 'conv3',
        updatedAt: '2026-09-24T10:00:00Z',
      },
    ]);
  });

  it('shows an artist their own, unassigned and appointment-linked projects only', () => {
    const artist2 = buildPipeline(
      input(),
      { id: 'artist2', role: 'staff' },
      now,
    );
    expect(artist2.projects.map((p) => p.projectId)).toEqual(['p2']);
    expect(artist2.leadsWithoutProject.map((l) => l.customerId)).toEqual([
      'c3',
    ]);

    const artist3 = buildPipeline(
      input(),
      { id: 'artist3', role: 'staff' },
      now,
    );
    expect(artist3.leadsWithoutProject).toEqual([]);
  });

  it('falls back to the artist of the next appointment', () => {
    const { projects } = buildPipeline(
      input({
        projects: [
          {
            id: 'p1',
            customer: 'c1',
            title: '',
            stage: 'inquiry',
            stageChangedAt: null,
            primaryStaff: null,
            quoteMin: null,
            quoteMax: null,
            estimatedSessions: null,
            lostReason: null,
            lostNote: null,
          },
        ],
      }),
      admin,
      now,
    );
    expect(projects[0]).toMatchObject({
      stage: 'inquiry',
      staffId: 'artist1',
      lostReason: null,
    });
  });

  it('skips projects whose customer is gone', () => {
    expect(
      buildPipeline(input({ customers: [] }), admin, now).projects,
    ).toEqual([]);
  });
});
