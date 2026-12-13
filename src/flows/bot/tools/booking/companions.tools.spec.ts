import { describe, expect, it, vi } from 'vitest';
import type { CreatePendingHoldResult } from '../../../../domain/appointments/availability/holds.service.js';
import { buildBookingCreationTools } from './creation.tools.js';

const MON = '2027-03-08';

/** collect_tattoo_info over fakes: what the customer and staff are told about each person of a joint booking. */
function bookTogether(
  friendHold: CreatePendingHoldResult['status'],
  extraInput: Record<string, unknown> = {},
) {
  const sent: string[] = [];
  const notes: { title: string; type?: string }[] = [];
  let holds = 0;
  const ctx = {
    conversationId: 'conv1',
    customerId: 'cust1',
    customerLanguage: 'he',
    conversationState: 'COLLECTING_INFO',
    customerPhone: '972500000000',
    waClient: {
      sendText: vi.fn(async ({ body }: { body: string }) => {
        sent.push(body);
        return { wamid: `w${sent.length}` };
      }),
    },
    transitionState: vi.fn(async (to: string) => {
      ctx.conversationState = to;
      return { from: 'COLLECTING_INFO' };
    }),
    notifyStaff: vi.fn(async (title: string, _m: string, type?: string) => {
      notes.push({ title, type });
    }),
    botTool: (
      _d: string,
      schema: { parse: (x: unknown) => unknown },
      exec: (x: unknown) => Promise<unknown>,
    ) => ({ execute: (input: unknown) => exec(schema.parse(input)) }),
    services: {
      conversations: {
        conversation: async () => ({
          tattooInfo: { appointmentType: 'tattoo' },
        }),
        inboundText: async () => 'פרפר קטן',
        hasInboundImage: async () => true,
        customer: async () => ({ name: 'דנה' }),
      },
      studio: {
        activeArtists: async () => [
          { id: 's1', name: 'דור' },
          { id: 's2', name: 'רועי' },
        ],
        staff: async (id: string) =>
          ({ s1: { name: 'דור' }, s2: { name: 'רועי' } })[id] ?? null,
      },
      holds: {
        createPendingHold: vi.fn(async (_input: unknown) => {
          holds += 1;
          return holds === 1
            ? { status: 'created', appointmentId: 'own' }
            : {
                status: friendHold,
                appointmentId: friendHold === 'created' ? 'friend' : null,
              };
        }),
      },
      projectPolicy: {
        resolved: async () => ({ depositPerSession: 'required' }),
      },
      messages: { record: async () => null },
    },
  };
  const tool = (
    buildBookingCreationTools(ctx as never) as unknown as Record<
      string,
      { execute: (i: unknown) => Promise<{ message: string }> }
    >
  ).collect_tattoo_info!;
  const run = () =>
    tool.execute({
      type: 'tattoo',
      designDescription: 'פרפר קטן',
      placementSpot: 'פרק כף היד',
      staffId: 's1',
      date: MON,
      timeSlot: '12:00',
      ...extraInput,
      additionalSessions: [
        {
          personName: 'מאיה',
          type: 'tattoo',
          designDescription: 'כוכב',
          placementSpot: 'קרסול',
          staffId: 's2',
          date: MON,
          timeSlot: '12:00',
        },
      ],
    });
  return { run, sent, notes, holds: ctx.services.holds.createPendingHold };
}

describe('collect_tattoo_info for two people', () => {
  it("tells the customer the friend was not booked and alerts staff, when the friend's hold fails", async () => {
    const { run, sent, notes } = bookTogether('slot_taken');
    const result = await run();
    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain('רשמתי את הבקשה שלך');
    expect(sent[1]).toContain('הבקשה של מאיה לא הצלחתי לרשום');
    expect(notes.map((n) => n.title)).toContain(
      'לא נקבע תור עבור מאיה (הזמנה זוגית)',
    );
    expect(result.message).toContain('מאיה: לא נקבע');
  });

  it("names the friend in the friend's confirmation instead of repeating the customer's", async () => {
    const { run, sent } = bookTogether('created');
    await run();
    expect(sent).toHaveLength(2);
    expect(sent[1]).toContain('רשמתי גם את הבקשה של מאיה');
    expect(sent[1]).toContain('רועי');
    expect(sent[1]).not.toContain('הבקשה שלך');
  });

  it('tells the customer when the friend asked for a time outside the artist working hours', async () => {
    const { run, sent } = bookTogether('outside_working_hours');
    await run();
    expect(sent[1]).toContain('את הבקשה של מאיה לא הצלחתי לרשום');
    expect(sent[1]).toContain('מחוץ לשעות העבודה');
  });

  it('never lets the model mark a hold as a staff-approved exception', async () => {
    const { run, holds } = bookTogether('created', { allowException: true });
    await run();
    expect(holds).toHaveBeenCalledTimes(2);
    for (const [input] of holds.mock.calls)
      expect(input).not.toHaveProperty('allowException');
  });
});
