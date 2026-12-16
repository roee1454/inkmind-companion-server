// Copy this file to scenarios/<name>.mjs (the file name is the scenario name) and fill it in.
//
//   needs   scenarios that must have passed first; their steps' state is yours (`state.ownerId`, ...)
//   order   run order: higher than everything in `needs`; 10-ish steps apart so one can slide in between
//   steps   name → async (ctx) => {...}; the first failing step ends the scenario and skips its dependents
//
// ctx (see lib/):
//   ok(method, path, { body, as }, status?)   expects a 2xx (or `status`), returns the body
//   fails(method, path, { body, as }, status) expects exactly that refusal, returns the problem body
//   api(...)                                  the raw { status, body }
//   as: 'owner' (default) | 'artist' | null   whose token to send; a fixture role in fixtures.users
//   state                                     ids made so far; add yours, later scenarios read them
//   fixtures                                  fixed data (users, customers, lead, quote, botReplies, engineTurn, inDays)
//   customerWrites({ from, text })            a customer writes on WhatsApp, signed as Meta signs it
//   whatsapp.sent / .receipts / .clear()      what the server sent through the fake Graph API
//   model.script(...fixtures.engineTurn(reading, text))  what the fake interpreter and phraser answer; model.calls records them
//   waitFor(what, fn, { timeoutMs })          polls until fn() is truthy
//
// A defect that exists today goes in as { knownBug: 'what is wrong', run }: it shows as KNOWN while it fails and
// fails the run once it is fixed, so the marker is removed with the fix.
//
// Ideas not written yet (edge cases to grow into):
//   - the model fails or is not scripted: staff are told, the customer gets nothing
//   - the 24-hour window is closed (whatsapp.failNext = 131047): a template goes out instead
//   - a double booking, a booking on a closure or a time block
//   - cancellation inside and outside the cutoff, the waitlist offering the freed slot
//   - a health-declaration form submitted for a known and for an unknown phone
//   - an artist who sees only their own customers
import { defineScenario } from '../lib/scenario.mjs';

export default defineScenario({
  name: '_template',
  needs: ['studio-setup'],
  order: 100,
  describe: 'one line: the story this scenario tells',
  steps: {
    'the first thing that happens': async ({ ok, assert }) => {
      const me = await ok('GET', '/auth/me');
      assert.ok(me.id);
    },
  },
});
