import { defineScenario } from '../lib/scenario.mjs';

// The tattoo day: the session is closed with its price and payments, and the money shows up everywhere it should.
export default defineScenario({
  name: 'session',
  needs: ['booking'],
  order: 50,
  describe: 'close the session → payments → project completed → analytics and customer card agree',
  steps: {
    'closing a session needs a final price or a waiver': ({ fails, state }) =>
      fails('POST', `/appointments/${state.bookingId}/close-session`, { body: { chargeWaived: false, payments: [], completesProject: false } }, 400),

    'closing it records the rest of the payment and completes the project': async ({ ok, assert, state, fixtures }) => {
      const finalPrice = 800;
      const rest = finalPrice - fixtures.quote.depositAmount;
      const f = await ok('POST', `/appointments/${state.bookingId}/close-session`, {
        body: { finalPrice, chargeWaived: false, payments: [{ method: 'bit', amount: rest }], completesProject: true },
      });
      assert.equal(f.balance.paid, finalPrice, 'the deposit and the rest add up to the final price');
      assert.equal(f.balance.due, 0);
      assert.equal(f.appointments[0].status, 'completed');
      assert.equal((await ok('GET', `/projects/${state.bookingProjectId}`)).stage, 'completed');
    },

    'the finance read lists both payments': async ({ ok, assert, state }) => {
      const f = await ok('GET', `/projects/${state.bookingProjectId}/finance`);
      assert.equal(f.payments.length, 2);
      assert.deepEqual(f.payments.map((p) => p.amount).sort((a, b) => a - b), [200, 600]);
    },

    'a session cannot be closed twice': ({ fails, state }) =>
      fails('POST', `/appointments/${state.bookingId}/close-session`, { body: { finalPrice: 800, chargeWaived: false, payments: [], completesProject: true } }, 409),

    'analytics counts the revenue and the booked customer': async ({ ok, assert }) => {
      const a = await ok('GET', '/analytics/studio');
      assert.equal(a.totalRevenueIls, 800);
      assert.ok(a.totalBookedCustomers >= 1);
    },

    'the customer card shows the completed project': async ({ ok, assert, state }) => {
      const o = await ok('GET', `/customers/${state.leadCustomerId}/overview`);
      assert.ok(o.projects.some((p) => p.projectId === state.bookingProjectId && p.stage === 'completed'));
    },

    'the lead is now a customer with a lifecycle beyond "lead"': async ({ ok, assert, state }) => {
      assert.notEqual((await ok('GET', `/customers/${state.leadCustomerId}`)).lifecycle, 'lead');
    },
  },
});
