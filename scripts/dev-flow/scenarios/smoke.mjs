import { defineScenario } from '../lib/scenario.mjs';

// The rest of the surface, one cheap check each. A new journey that touches one of these moves its step out.
export default defineScenario({
  name: 'smoke',
  needs: ['session'],
  order: 90,
  describe: 'events, devices, assistant, integrations, health-declaration webhook, deletion rules, staff deactivation',
  steps: {
    'the change stream opens for a signed-in member and not for anyone else': async ({ fails, token, base, assert }) => {
      await fails('GET', '/events', { as: null }, 401);
      const ctl = new AbortController();
      const res = await fetch(`${base}/events`, { headers: { authorization: `Bearer ${await token('owner')}` }, signal: ctl.signal });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
      ctl.abort();
    },

    'a device registers and is removed': async ({ ok }) => {
      const d = await ok('POST', '/devices', { body: { platform: 'fcm', token: 'flow-device-token' } });
      await ok('DELETE', `/devices/${d.id}`, {}, [200, 204]);
    },

    'the staff assistant lists its conversations': async ({ ok }) => {
      await ok('GET', '/assistant/conversations');
      await ok('GET', '/assistant/conversations/pending-actions-count');
    },

    'the integrations report what is configured': async ({ ok, fails, assert, state }) => {
      const s = await ok('GET', '/whatsapp/settings');
      assert.equal(s.hasAppSecret, true);
      await ok('GET', '/google-calendar/connections');
      await fails('POST', `/staff/${state.artistId}/google-calendar/connect`, { body: {} }, 503);
    },

    'the health-declaration webhook refuses a form without its secret': ({ fails }) =>
      fails('POST', '/webhooks/health-declaration', { as: null, body: { 'שם מלא': 'x' } }, 401),

    'a customer with payments cannot be deleted, a fresh one can': async ({ ok, fails, assert, state }) => {
      const blocked = await ok('GET', `/database/delete-impact?collection=customers&id=${state.leadCustomerId}`);
      assert.ok(blocked.blockers.length >= 1);
      const fresh = await ok('POST', '/customers', { body: { phone: '+15555550199', name: 'זמני' } });
      assert.equal((await ok('GET', `/database/delete-impact?collection=customers&id=${fresh.id}`)).blockers.length, 0);
      await ok('POST', '/database/delete', { body: { collection: 'customers', id: fresh.id } }, [200, 201, 204]);
      await fails('GET', `/customers/${fresh.id}`, {}, 404);
    },

    'deactivating an artist revokes their tokens': async ({ ok, fails, state, fixtures, api, assert }) => {
      const login = await api('POST', '/auth/login', { as: null, body: { email: fixtures.users.artist.email, password: fixtures.users.artist.password } });
      assert.equal(login.status, 200);
      await ok('PATCH', `/staff/${state.artistId}`, { body: { active: false } });
      await fails('POST', '/auth/refresh', { as: null, body: { refreshToken: login.body.refreshToken } }, 401);
    },
  },
});
