import { defineScenario } from '../lib/scenario.mjs';

// The rest of the surface, one cheap check each. A new journey that touches one of these moves its step out.
export default defineScenario({
  name: 'smoke',
  needs: ['session'],
  order: 90,
  describe: 'events, devices, integrations, health-declaration webhook, staff deactivation',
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

    'the integrations report what is configured': async ({ ok, fails, assert, state }) => {
      const s = await ok('GET', '/whatsapp/settings');
      assert.equal(s.hasAppSecret, true);
      await ok('GET', '/google-calendar/connections');
      await fails('POST', `/staff/${state.artistId}/google-calendar/connect`, { body: {} }, 503);
    },

    'the health-declaration webhook refuses a form without its secret': ({ fails }) =>
      fails('POST', '/webhooks/health-declaration', { as: null, body: { 'שם מלא': 'x' } }, 401),

    'deactivating an artist revokes their tokens': async ({ ok, fails, state, signIn }) => {
      const session = await signIn('artist');
      await ok('PATCH', `/staff/${state.artistId}`, { body: { active: false } });
      await fails('POST', '/auth/refresh', { as: null, body: { refreshToken: session.refreshToken } }, 401);
    },
  },
});
