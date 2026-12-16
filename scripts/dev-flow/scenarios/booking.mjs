import { defineScenario } from '../lib/scenario.mjs';

// A lead becomes a booked customer: staff book, quote, take the deposit, confirm, and the reminder goes out.
export default defineScenario({
  name: 'booking',
  needs: ['ai-agent'],
  order: 40,
  describe: 'lead → appointment → price quote → deposit → confirmed → reminder timer',
  steps: {
    'a price quote is refused until the health-declaration form is configured': async ({ ok, fails, assert, state, fixtures, inDays }) => {
      const conv = (await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId);
      state.leadCustomerId = conv.customerId;
      const a = await ok('POST', '/appointments', {
        body: { customerId: conv.customerId, staffId: state.artistId, startTime: inDays(3), durationMinutes: 120, tattooDescription: 'קעקוע קטן על היד' },
      });
      assert.equal(a.status, 'pending');
      state.bookingId = a.id;
      state.bookingProjectId = a.projectId;
      const problem = await fails('POST', `/appointments/${a.id}/price-quote`, { body: fixtures.quote }, 409);
      assert.equal(problem.code, 'health_declaration_url_missing');
    },

    'with the form configured the quote goes to the customer on WhatsApp': async ({ ok, assert, state, fixtures, whatsapp }) => {
      await ok('PATCH', '/settings/policy', { body: { healthDeclarationFormUrl: fixtures.studio.healthDeclarationFormUrl } });
      whatsapp.clear();
      await ok('POST', `/appointments/${state.bookingId}/price-quote`, { body: fixtures.quote });
      assert.ok(whatsapp.sent.length >= 1, 'a message reached the customer');
      const text = whatsapp.sent.map((m) => m.body ?? '').join('\n');
      assert.ok(text.includes(String(fixtures.quote.priceMinIls)) && text.includes(String(fixtures.quote.priceMaxIls)), `the quote shows the price range: ${text.slice(0, 200)}`);
      assert.ok(whatsapp.sent.every((m) => m.to.includes(fixtures.lead.phone)));
      const a = await ok('GET', `/appointments/${state.bookingId}`);
      assert.equal(a.priceMin, fixtures.quote.priceMinIls);
      assert.equal(a.depositAmount, fixtures.quote.depositAmount);
    },

    'the project records the quote': async ({ ok, assert, state, fixtures }) => {
      const p = await ok('GET', `/projects/${state.bookingProjectId}`);
      assert.equal(p.quoteMin, fixtures.quote.priceMinIls);
      assert.equal(p.quoteMax, fixtures.quote.priceMaxIls);
      assert.equal(p.customer.id, state.leadCustomerId);
    },

    'confirming the deposit books the appointment and puts the deposit on the project': async ({ ok, assert, state, fixtures }) => {
      await ok('POST', `/conversations/${state.leadConversationId}/deposit/confirm`, { body: {} });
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
