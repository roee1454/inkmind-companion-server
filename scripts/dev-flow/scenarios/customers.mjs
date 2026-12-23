import { defineScenario } from '../lib/scenario.mjs';

// A studio with a few customers of different kinds.
export default defineScenario({
  name: 'customers',
  needs: ['studio-setup'],
  order: 20,
  describe: 'three customers from different sources, search, VIP, duplicate phone, the blacklist',
  steps: {
    'three customers are created': async ({ ok, assert, state, fixtures }) => {
      state.customers = {};
      for (const [key, c] of Object.entries(fixtures.customers)) {
        const created = await ok('POST', '/customers', { body: { name: c.name, phone: c.phone, source: c.source, isVip: c.isVip ?? false } });
        assert.equal(created.lifecycle, 'lead');
        state.customers[key] = created.id;
      }
      assert.equal((await ok('GET', '/customers')).items.length, 3);
    },

    'the same phone cannot be created twice': ({ fails, fixtures }) =>
      fails('POST', '/customers', { body: { phone: fixtures.customers.dana.phone, name: 'כפול' } }, 409),

    'search finds a customer by name and by phone': async ({ ok, assert, state, fixtures }) => {
      const byName = await ok('GET', `/customers?q=${encodeURIComponent('יוסי')}`);
      assert.deepEqual(byName.items.map((c) => c.id), [state.customers.yossi]);
      const byPhone = await ok('GET', `/customers?q=${encodeURIComponent(fixtures.customers.maya.phone)}`);
      assert.deepEqual(byPhone.items.map((c) => c.id), [state.customers.maya]);
    },

    'a customer can be edited and the VIP flag sticks': async ({ ok, assert, state }) => {
      await ok('PATCH', `/customers/${state.customers.dana}`, { body: { email: 'dana@example.test', allergies: 'לטקס' } });
      const c = await ok('GET', `/customers/${state.customers.dana}`);
      assert.equal(c.email, 'dana@example.test');
      assert.equal(c.allergies, 'לטקס');
      assert.equal((await ok('GET', `/customers/${state.customers.yossi}`)).isVip, true);
    },

    'a customer goes on the blacklist, shows in the list, and comes off': async ({ ok, fails, assert, state }) => {
      const id = state.customers.maya;
      await fails('PUT', `/customers/${id}/blacklist`, { body: { reason: 'other' } }, 400);
      const marked = await ok('PUT', `/customers/${id}/blacklist`, { body: { reason: 'no_show', note: 'לא הגיעה פעמיים' } });
      assert.equal(marked.blacklist.reason, 'no_show');
      assert.equal(marked.blacklist.by, 'staff');
      const listed = await ok('GET', '/customers?blacklisted=true');
      assert.deepEqual(listed.items.map((c) => c.id), [id]);
      assert.equal((await ok('DELETE', `/customers/${id}/blacklist`)).blacklist, null);
      assert.equal((await ok('GET', '/customers?blacklisted=true')).items.length, 0);
    },
  },
});
