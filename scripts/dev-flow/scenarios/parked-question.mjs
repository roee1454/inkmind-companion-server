import { defineScenario } from '../lib/scenario.mjs';

// BC-087: a question the bot has no answer for waits for staff while the bot keeps the conversation; staff answer it
// from the app without taking the conversation.
export default defineScenario({
  name: 'parked-question',
  needs: ['ai-agent'],
  order: 35,
  describe: 'parking on → the lead asks something the bot cannot answer → parked, bot keeps going → staff answer, bot still in charge',
  steps: {
    'with parking on, an unknown question is parked and the bot keeps the conversation': async ({ ok, assert, state, model, whatsapp, fixtures, customerWrites, waitFor }) => {
      // ai-agent may end with the conversation handed to staff (its last turn has no catch-up reply scripted): the bot takes it back.
      await ok('POST', `/conversations/${state.leadConversationId}/resume-bot`, { body: { triggerTurn: false } });
      await ok('PATCH', '/settings/customer-bot', { body: { parkUnknownQuestions: true } });
      assert.equal((await ok('GET', '/settings/customer-bot')).parkUnknownQuestions, true);
      model.reset();
      whatsapp.clear();
      const [reading] = fixtures.engineTurn({ intent: 'question', question: 'יש חניה ליד הסטודיו?' }, '');
      model.script(reading, {
        text: JSON.stringify({ messages: ['את זה אני בודק עם הצוות, ומישהו יחזור אליך כאן. בינתיים, איפה על היד?'], parked: [{ question: 'האם יש חניה ליד הסטודיו', topic: 'parking' }] }),
      });
      await customerWrites({ from: state.leadPhone, text: 'יש חניה ליד הסטודיו?' });
      const sent = await waitFor('the bot reply on WhatsApp', () => whatsapp.sent.length > 0 && whatsapp.sent, { timeoutMs: 40_000 });
      assert.ok(sent[0].body.includes('בינתיים'), sent[0].body);
      const { questions } = await ok('GET', `/parked-questions?conversationId=${state.leadConversationId}`);
      assert.equal(questions.length, 1);
      assert.equal(questions[0].topic, 'parking');
      assert.equal(questions[0].state, 'open');
      const conv = (await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId);
      assert.equal(conv.control, 'bot', 'the bot keeps the conversation');
      assert.equal(conv.openParkedQuestions, 1);
      state.parkedQuestionId = questions[0].id;
    },

    'staff answer from the app: the customer gets it and the bot stays in charge': async ({ ok, assert, state, whatsapp }) => {
      whatsapp.clear();
      const message = await ok('POST', `/parked-questions/${state.parkedQuestionId}/answer`, { body: { text: 'יש חניון כחול-לבן ממש ליד 🖤' } });
      assert.equal(message.answersParkedQuestion, state.parkedQuestionId);
      assert.equal(whatsapp.sent.length, 1);
      assert.equal(whatsapp.sent[0].body, 'יש חניון כחול-לבן ממש ליד 🖤');
      const conv = (await ok('GET', '/conversations')).find((c) => c.id === state.leadConversationId);
      assert.equal(conv.control, 'bot');
      assert.equal(conv.openParkedQuestions, 0);
      const { questions } = await ok('GET', `/parked-questions?state=all&conversationId=${state.leadConversationId}`);
      assert.equal(questions[0].state, 'answered');
      await ok('PATCH', '/settings/customer-bot', { body: { parkUnknownQuestions: false } });
    },
  },
});
