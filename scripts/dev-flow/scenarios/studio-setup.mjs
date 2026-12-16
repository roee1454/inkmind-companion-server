import { defineScenario } from '../lib/scenario.mjs';

// The first minutes of a new studio: the owner appears, finishes onboarding, and sets the studio up.
export default defineScenario({
  name: 'studio-setup',
  order: 10,
  describe: 'first owner → onboarding → payment policy → team → closures, FAQ, time blocks',
  steps: {
    'the server is healthy and publishes its contract': async ({ ok, assert, base }) => {
      assert.equal((await ok('GET', '/health', { as: null })).database, 'up');
      const doc = await (await fetch(`${new URL(base).origin}/docs-json`)).json();
      assert.ok(Object.keys(doc.paths).length > 100);
    },

    'protected routes refuse a request without a token': ({ fails }) => fails('GET', '/customers', { as: null }, 401),

    'a fresh database needs bootstrap': async ({ ok, assert }) => {
      assert.equal((await ok('GET', '/auth/bootstrap-status', { as: null })).needsBootstrap, true);
    },

    'bootstrap mails a code, and the code creates the owner and signs them in': async ({ ok, fails, assert, setToken, state, fixtures, mailedCode }) => {
      const { owner } = fixtures.users;
      await ok('POST', '/auth/bootstrap/code', { as: null, body: { email: owner.email } }, 202);
      await fails('POST', '/auth/bootstrap', { as: null, body: { name: owner.name, email: owner.email, phone: owner.phone, code: '000000' } }, 401);
      const s = await ok('POST', '/auth/bootstrap', {
        as: null,
        body: { name: owner.name, email: owner.email, phone: owner.phone, code: mailedCode(owner.email) },
      });
      assert.equal(s.staff.role, 'owner');
      setToken('owner', s.accessToken);
      state.ownerId = s.staff.id;
      state.ownerRefresh = s.refreshToken;
    },

    'bootstrap is closed afterwards': async ({ ok, fails, assert, fixtures }) => {
      assert.equal((await ok('GET', '/auth/bootstrap-status', { as: null })).needsBootstrap, false);
      const { owner } = fixtures.users;
      await fails('POST', '/auth/bootstrap/code', { as: null, body: { email: owner.email } }, 409);
    },

    'signing in with a code works, a wrong code does not, and tokens refresh': async ({ ok, fails, assert, fixtures, state, setToken, signIn }) => {
      const { owner } = fixtures.users;
      assert.ok((await signIn('owner')).accessToken);
      await fails('POST', '/auth/code/verify', { as: null, body: { email: owner.email, code: '000000' } }, 401);
      assert.equal((await ok('GET', '/auth/me')).id, state.ownerId);
      const r = await ok('POST', '/auth/refresh', { as: null, body: { refreshToken: state.ownerRefresh } });
      setToken('owner', r.accessToken);
    },

    'onboarding lists what is missing and refuses to complete': async ({ ok, fails, assert }) => {
      const gaps = await ok('GET', '/onboarding/gaps');
      assert.deepEqual(gaps.map((g) => g.step), [1, 3, 4], 'studio name, portfolio and work hours (the owner gave a phone at bootstrap)');
      await fails('POST', '/onboarding/complete', { body: {} }, 409);
    },

    'the wizard steps fill the gaps and onboarding completes': async ({ ok, assert, state, fixtures }) => {
      const { studio } = fixtures;
      await ok('PATCH', '/settings/studio', { body: { studioName: studio.name } });
      await ok('PATCH', `/staff/${state.ownerId}`, { body: { portfolioUrl: studio.portfolioUrl, workHours: studio.workHours } });
      assert.deepEqual(await ok('GET', '/onboarding/gaps'), []);
      await ok('POST', '/onboarding/complete', { body: {} });
      assert.equal((await ok('GET', '/settings/studio')).onboardingCompleted, true);
    },

    'the payment policy is set and read back': async ({ ok, assert, fixtures }) => {
      const { studio } = fixtures;
      await ok('PATCH', '/settings/policy', {
        body: { paymentInstructions: studio.paymentInstructions, depositRequired: true, depositAmount: studio.depositAmount },
      });
      const p = await ok('GET', '/settings/policy');
      assert.equal(p.depositRequired, true);
      assert.equal(p.depositAmount, studio.depositAmount);
      for (const path of ['/settings/project-policy', '/settings/ai', '/settings/customer-bot']) await ok('GET', path);
    },

    'an artist joins the team through the invite link': async ({ ok, assert, state, fixtures, setToken }) => {
      const { artist } = fixtures.users;
      const created = await ok('POST', '/staff', { body: { name: artist.name, email: artist.email } });
      state.artistId = created.staff.id;
      const token = new URL(created.inviteUrl).searchParams.get('token');
      const joined = await ok('POST', '/auth/invite/accept', { as: null, body: { token, phone: '0507654321' } }, 201);
      setToken('artist', joined.accessToken);
      await ok('PATCH', `/staff/${state.artistId}`, { body: { phone: '0507654321', workHours: fixtures.studio.workHours } });
      assert.ok(await ok('GET', '/auth/me', { as: 'artist' }));
      assert.ok((await ok('GET', '/staff')).some((s) => s.id === state.artistId));
    },

    'an artist cannot change studio settings': ({ fails }) =>
      fails('PATCH', '/settings/studio', { as: 'artist', body: { studioName: 'Hacked' } }, 403),

    'closures: create, edit, batch with a duplicate, keep the real ones': async ({ ok, assert, fixtures }) => {
      const [first, second] = fixtures.closures;
      const c = await ok('POST', '/closures', { body: first });
      await ok('PATCH', `/closures/${c.id}`, { body: { reason: `${first.reason} (ערב חג)` } });
      await ok('POST', '/closures/batch', { body: { items: [second, first] } });
      const list = await ok('GET', '/closures');
      assert.equal(list.filter((x) => x.date === first.date).length, 1, 'an existing date is skipped');
      assert.equal(list.length, 2);
    },

    'FAQ entries are kept for the bot': async ({ ok, assert, fixtures, state }) => {
      state.faqIds = [];
      for (const f of fixtures.faq) state.faqIds.push((await ok('POST', '/faq', { body: f })).id);
      const u = await ok('PUT', `/faq/${state.faqIds[0]}`, { body: { ...fixtures.faq[0], answer: 'מ-500 ש"ח' } });
      assert.equal(u.answer, 'מ-500 ש"ח');
      // The studio starts with the default entries a migration seeds; ours are added to them.
      const ids = (await ok('GET', '/faq')).map((f) => f.id);
      assert.ok(state.faqIds.every((id) => ids.includes(id)));
    },

    'a time block is created and removed': async ({ ok, assert, state, inDays }) => {
      const b = await ok('POST', '/time-blocks', { body: { staffId: state.artistId, startTime: inDays(40, 8), endTime: inDays(40, 12), reason: 'חופשה' } });
      assert.ok((await ok('GET', `/time-blocks?staffId=${state.artistId}`)).some((x) => x.id === b.id));
      await ok('DELETE', `/time-blocks/${b.id}`, {}, [200, 204]);
    },

    'the dashboard checklist items can be dismissed': async ({ ok, assert }) => {
      await ok('POST', '/onboarding/checklist/items/google_calendar/dismiss', { body: {} }, [200, 201, 204]);
      assert.equal((await ok('GET', '/onboarding/checklist')).items.google_calendar.dismissed, true);
      await ok('POST', '/onboarding/checklist/dismiss', { body: {} }, [200, 201, 204]);
      assert.equal((await ok('GET', '/onboarding/checklist')).cardDismissed, true);
    },
  },
});
