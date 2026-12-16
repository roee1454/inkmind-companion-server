import { defineScenario } from '../lib/scenario.mjs';

// A lead becomes a booked customer: staff book, set the quote, confirm with the deposit, and the reminder goes out.
export default defineScenario({
  name: 'booking',
  needs: ['ai-agent'],
  order: 40,
  describe: 'lead → appointment → quote → confirmed with deposit → reminder timer',
  steps: {
    'staff book the lead and set the quote on the appointment': async ({ ok, assert, state, fixtures, inDays }) => {
      const conv = (await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId);
      state.leadCustomerId = conv.customerId;
      const a = await ok('POST', '/appointments', {
        body: { customerId: conv.customerId, staffId: state.artistId, startTime: inDays(3), durationMinutes: 120, tattooDescription: 'קעקוע קטן על היד' },
      });
      assert.equal(a.status, 'pending');
      state.bookingId = a.id;
      state.bookingProjectId = a.projectId;
      const quoted = await ok('PATCH', `/appointments/${a.id}`, {
        body: { priceMin: fixtures.quote.priceMinIls, priceMax: fixtures.quote.priceMaxIls, depositAmount: fixtures.quote.depositAmount },
      });
      assert.equal(quoted.priceMin, fixtures.quote.priceMinIls);
      assert.equal(quoted.depositAmount, fixtures.quote.depositAmount);
    },

    'the project records the quote': async ({ ok, assert, state, fixtures }) => {
      const p = await ok('GET', `/projects/${state.bookingProjectId}`);
      assert.equal(p.quoteMin, fixtures.quote.priceMinIls);
      assert.equal(p.quoteMax, fixtures.quote.priceMaxIls);
      assert.equal(p.customer.id, state.leadCustomerId);
    },

    'confirming with the deposit paid books the appointment and puts the deposit on the project': async ({ ok, assert, state, fixtures }) => {
      await ok('PATCH', `/appointments/${state.bookingId}`, { body: { status: 'confirmed', depositPaid: true } });
      const a = await ok('GET', `/appointments/${state.bookingId}`);
      assert.equal(a.status, 'confirmed');
      assert.equal(a.projectBalance.paid, fixtures.quote.depositAmount);
    },

    'staff were told about the booking': async ({ ok, assert }) => {
      const n = await ok('GET', '/notifications');
      assert.ok(n.items.some((i) => i.title.includes('תור')), 'an appointment notification exists');
    },

    'the confirmed appointment gets the bot\'s reminder timer, and the lifecycle sends no reminder of its own': async ({ ok, assert, state, waitFor }) => {
      const { timerJobIds } = await import('../lib/env.mjs');
      // Starts in 3 days at 09:00 UTC: the 3-day reminder (10:00 today) has passed, the 1-day one is set.
      const ids = await waitFor('the reminder timer', async () => {
        const all = await timerJobIds();
        return all.some((id) => id.startsWith(`appointments-${state.bookingId}-reminder_due-`)) && all;
      });
      assert.ok(ids.some((id) => id.startsWith(`appointments-${state.bookingId}-end_passed-`)));
      const tick = await ok('POST', '/lifecycle/tick', { body: {} });
      assert.equal(tick.total, 0, 'reminders are the engine\'s timers now (BC-055)');
    },
  },
});
