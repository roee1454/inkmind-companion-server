import { defineScenario } from '../lib/scenario.mjs';

// The customer bot (the booking engine): switched off, answers once switched on, steps aside when staff take over.
// The model and WhatsApp are the local fakes: each engine turn is an interpreter call and a phraser call, both scripted.
export default defineScenario({
  name: 'ai-agent',
  needs: ['customers'],
  order: 30,
  describe: 'bot off → on → a lead writes → bot answers → staff take over → bot silent → resume',
  steps: {
    'with the bot off a lead who writes gets no answer': async ({ ok, assert, state, model, whatsapp, fixtures, customerWrites }) => {
      await ok('PATCH', '/settings/customer-bot', { body: { botLevel: 'off' } });
      assert.equal((await ok('GET', '/settings/customer-bot')).botLevel, 'off');
      model.reset();
      await customerWrites({ from: fixtures.lead.phone, name: fixtures.lead.name, text: fixtures.lead.firstMessage });
      const conv = (await ok('GET', '/conversations')).find((c) => c.customerPhone.includes(fixtures.lead.phone));
      assert.ok(conv, 'the inbound message opens a conversation');
      assert.equal(conv.status, 'staff_handling', 'with the bot off a new conversation goes to staff');
      assert.equal(conv.control, 'staff', 'and staff answer it, not the bot');
      assert.equal(conv.botTurnPhase, null, 'no bot turn is scheduled while the bot is off');
      assert.equal(conv.lastMessagePreview, fixtures.lead.firstMessage);
      assert.equal(model.calls.length, 0);
      assert.equal(whatsapp.sent.length, 0);
      state.leadConversationId = conv.id;
      state.leadPhone = fixtures.lead.phone;
    },

    'an unsigned or wrongly signed webhook is refused': async ({ fails, fixtures, secrets }) => {
      const { inboundPayload, signPayload } = await import('../lib/helpers.mjs');
      const payload = inboundPayload({ id: 'wamid.forged', from: fixtures.lead.phone, text: 'forged' });
      await fails('POST', '/webhooks/whatsapp', { as: null, body: payload }, 403);
      const bad = signPayload(payload, `${secrets.appSecret}-wrong`);
      await fails('POST', '/webhooks/whatsapp', { as: null, raw: bad.raw, headers: { 'x-hub-signature-256': bad.signature } }, 403);
    },

    'switching the bot on does not take conversations that staff already hold': async ({ ok, assert, state }) => {
      // The bot sends its replies itself (supervised keeps them as drafts for staff). Around the clock, so the run
      // does not depend on the hour it starts at (the studio default is 09:00-21:00, BC-058).
      await ok('PATCH', '/settings/customer-bot', { body: { botLevel: 'free', botScheduleMode: 'always_on' } });
      assert.equal((await ok('GET', '/settings/customer-bot')).botLevel, 'free');
      assert.equal((await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId).status, 'staff_handling');
    },

    'handing the lead to the bot makes it answer the waiting message at once': async ({ ok, assert, state, model, whatsapp, fixtures, waitFor }) => {
      model.reset();
      whatsapp.clear();
      model.script(...fixtures.engineTurn({ intent: 'book', kind: 'session' }, fixtures.botReplies.greeting));
      await ok('POST', `/conversations/${state.leadConversationId}/resume-bot`, { body: {} }); // triggerTurn defaults to true
      const sent = await waitFor('the bot reply on WhatsApp', () => whatsapp.sent.length > 0 && whatsapp.sent);
      assert.ok(sent[0].body.includes(fixtures.botReplies.greeting), sent[0].body);
      assert.ok(sent[0].to.includes(fixtures.lead.phone));
      assert.equal((await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId).status, 'bot_active');
    },

    'the lead writes again: the debounce opens, the typing indicator shows, the bot answers': async ({ ok, assert, state, model, whatsapp, fixtures, customerWrites, waitFor }) => {
      model.reset();
      whatsapp.clear();
      model.script(...fixtures.engineTurn({ intent: 'give_details', description: 'שם של הבת שלי', placement: 'יד' }, fixtures.botReplies.details));
      await customerWrites({ from: fixtures.lead.phone, text: 'שם של הבת שלי על היד' });
      assert.equal((await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId).botTurnPhase, 'cooldown', 'the 10 s inbound debounce is open');
      const sent = await waitFor('the bot reply on WhatsApp', () => whatsapp.sent.length > 0 && whatsapp.sent, { timeoutMs: 40_000 });
      assert.ok(sent[0].body.includes(fixtures.botReplies.details), sent[0].body);
      assert.ok(whatsapp.receipts.some((r) => r.typing), 'the customer saw the typing indicator before the reply');
      assert.equal(model.calls.length, 2, 'one interpreter call and one phraser call');
      assert.ok(JSON.stringify(model.calls[0].messages).includes('<conversation>'), 'the interpreter got the conversation');
    },

    'the reply is in the thread as the bot, and the conversation shows it': async ({ ok, assert, state, fixtures, waitFor }) => {
      const thread = await waitFor('the bot message in the thread', async () => {
        const t = await ok('GET', `/conversations/${state.leadConversationId}/messages`);
        return t.messages.some((m) => m.senderType === 'ai_bot' && m.body?.includes(fixtures.botReplies.details)) && t;
      });
      assert.ok(thread.messages.some((m) => m.senderType === 'customer' && m.body === fixtures.lead.firstMessage));
      const conv = (await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId);
      assert.equal(conv.lastMessageSender, 'ai_bot');
    },

    'a redelivered webhook does not duplicate the customer message': async ({ ok, assert, state, fixtures, customerWrites }) => {
      const id = await customerWrites({ from: fixtures.lead.phone, text: 'הודעה אחת' });
      await customerWrites({ from: fixtures.lead.phone, text: 'הודעה אחת', id });
      const t = await ok('GET', `/conversations/${state.leadConversationId}/messages`);
      assert.equal(t.messages.filter((m) => m.body === 'הודעה אחת').length, 1);
      await ok('POST', `/conversations/${state.leadConversationId}/cancel-bot-turn`, { body: {} }, [200, 201, 204]);
    },

    'staff take over: the pending turn is cancelled and nothing is sent': async ({ ok, assert, state, model, whatsapp, fixtures, customerWrites }) => {
      await ok('POST', `/conversations/${state.leadConversationId}/take-over`, { body: {} }, [200, 201, 204]);
      model.reset();
      whatsapp.clear();
      await customerWrites({ from: fixtures.lead.phone, text: 'מישהו שם?' });
      assert.equal((await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId).status, 'staff_handling');
      // A turn that was pending would fire after the 10 s debounce: wait it out.
      await new Promise((r) => setTimeout(r, 11_000));
      assert.equal(model.calls.length, 0, 'the model was never asked');
      assert.equal(whatsapp.sent.length, 0, 'nothing was sent to the customer');
    },

    'the inbox stops showing "waiting for more messages" once staff took over': async ({ ok, assert, state }) => {
      assert.equal((await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId).botTurnPhase, null);
    },

    'a staff message goes out on WhatsApp and is stored as staff': async ({ ok, assert, state, whatsapp }) => {
      await ok('POST', `/conversations/${state.leadConversationId}/messages`, { body: { body: 'היי, כאן דנה מהסטודיו. אשמח לעזור.' } });
      assert.equal(whatsapp.sent.length, 1);
      assert.equal(whatsapp.sent[0].body, 'היי, כאן דנה מהסטודיו. אשמח לעזור.');
      const t = await ok('GET', `/conversations/${state.leadConversationId}/messages`);
      assert.ok(t.messages.some((m) => m.senderType === 'staff'));
    },

    'resuming the bot without a turn hands the conversation back; the next message is answered': async ({ ok, assert, state, model, whatsapp, fixtures, customerWrites, waitFor }) => {
      await ok('POST', `/conversations/${state.leadConversationId}/resume-bot`, { body: { triggerTurn: false } });
      assert.equal((await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId).status, 'bot_active');
      model.reset();
      whatsapp.clear();
      model.script(...fixtures.engineTurn({ intent: 'give_details', size: 'קטן' }, fixtures.botReplies.afterTakeover));
      await customerWrites({ from: state.leadPhone, text: 'קטן, בערך כמו קופסת גפרורים' });
      const sent = await waitFor('the bot answering again', () => whatsapp.sent.length > 0 && whatsapp.sent, { timeoutMs: 40_000 });
      assert.ok(sent.length >= 1);
      assert.ok(model.calls.length >= 1, 'the engine read the message');
    },
  },
});
