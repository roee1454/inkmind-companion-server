// Local stand-ins for the vendors the server talks to, running inside the runner:
//   - Meta's Graph API: records every outbound WhatsApp message (`whatsapp.sent`).
//   - The language models, Anthropic's Messages API and Google's Gemini API, on one address: both answer, in call order,
//     from the one script a scenario sets (`model.script(...)`).
// The flow server is pointed at them (WHATSAPP_GRAPH_URL, ANTHROPIC_BASE_URL, GEMINI_BASE_URL), so nothing leaves the machine.
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const readJson = async (req) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
};
const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
const listen = (server, port) =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

export async function startFakes({ graphPort, modelPort }) {
  // ------------------------------------------------------------ WhatsApp (Graph)
  const whatsapp = {
    /** Every outbound message, oldest first: { to, kind, body, template, raw }. */
    sent: [],
    /** Read receipts and typing indicators: { wamid, typing }. Not messages, so not in `sent`. */
    receipts: [],
    /** Fail the next send with this Graph error code (131047 = 24-hour window closed). */
    failNext: null,
    clear() {
      this.sent.length = 0;
      this.receipts.length = 0;
    },
    /** Waits until `count` more messages arrived (or the timeout), then returns all of them. */
    async waitForSent(count = 1, { timeoutMs = 30_000, since = 0 } = {}) {
      const deadline = Date.now() + timeoutMs;
      while (this.sent.length - since < count && Date.now() < deadline) await sleep(250);
      return this.sent;
    },
  };
  let wamid = 0;
  const graph = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const parts = url.pathname.split('/').filter(Boolean);
    if (req.method === 'POST' && parts[1] === 'messages') {
      const raw = await readJson(req);
      if (raw.status === 'read') {
        whatsapp.receipts.push({ wamid: raw.message_id, typing: Boolean(raw.typing_indicator) });
        return send(res, 200, { success: true });
      }
      if (whatsapp.failNext) {
        const code = whatsapp.failNext;
        whatsapp.failNext = null;
        return send(res, 400, { error: { message: 'dev-flow: scripted failure', code, type: 'OAuthException' } });
      }
      whatsapp.sent.push({
        to: raw.to,
        kind: raw.type,
        body: raw.text?.body ?? null,
        template: raw.template?.name ?? null,
        raw,
      });
      return send(res, 200, { messaging_product: 'whatsapp', contacts: [{ wa_id: raw.to }], messages: [{ id: `wamid.fake.${++wamid}` }] });
    }
    if (req.method === 'POST' && parts[1] === 'media') return send(res, 200, { id: `media.fake.${++wamid}` });
    if (req.method === 'GET' && parts[1] === 'message_templates') return send(res, 200, { data: [] });
    if (req.method === 'GET' && parts.length === 1) return send(res, 200, { display_phone_number: '+1 555 0100', verified_name: 'Flow Studio' });
    return send(res, 404, { error: { message: `dev-flow fake Graph: no route ${req.method} ${url.pathname}`, code: 100 } });
  });

  // ------------------------------------------------------------ Language models (Anthropic Messages, Gemini generateContent)
  const model = {
    /** Every request the server made: { system, messages, tools: [names], model }. */
    calls: [],
    queue: [],
    /** Replaces the script. Each entry answers one model call: { text } or { toolCalls: [{ name, input }] }. */
    script(...steps) {
      this.queue = [...steps];
    },
    reset() {
      this.queue = [];
      this.calls.length = 0;
    },
  };
  let msgId = 0;
  const gemini = async (req, res, name) => {
    const body = await readJson(req);
    model.calls.push({ model: name, system: body.systemInstruction, messages: body.contents, tools: [] });
    const step = model.queue.shift();
    if (!step) return send(res, 400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: 'dev-flow: the scenario scripted no model reply for this call' } });
    return send(res, 200, {
      candidates: [{ index: 0, content: { role: 'model', parts: [{ text: step.text }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
    });
  };
  const models = createServer(async (req, res) => {
    const geminiModel = /\/models\/([^/:]+):generateContent$/.exec(req.url)?.[1];
    if (req.method === 'POST' && geminiModel) return gemini(req, res, geminiModel);
    if (req.method !== 'POST' || !req.url.endsWith('/messages')) return send(res, 404, { type: 'error', error: { type: 'not_found_error', message: req.url } });
    const body = await readJson(req);
    model.calls.push({ model: body.model, system: body.system, messages: body.messages, tools: (body.tools ?? []).map((t) => t.name) });
    const step = model.queue.shift();
    // A 400, not a 5xx: the SDK retries 5xx and would hide the missing script behind seconds of backoff.
    if (!step) return send(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: 'dev-flow: the scenario scripted no model reply for this call' } });
    const content = step.toolCalls
      ? step.toolCalls.map((c, i) => ({ type: 'tool_use', id: `toolu_${msgId}_${i}`, name: c.name, input: c.input ?? {} }))
      : [{ type: 'text', text: step.text }];
    return send(res, 200, {
      id: `msg_fake_${++msgId}`,
      type: 'message',
      role: 'assistant',
      model: body.model,
      content,
      stop_reason: step.toolCalls ? 'tool_use' : 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5 },
    });
  });

  await listen(graph, graphPort);
  await listen(models, modelPort);
  return {
    whatsapp,
    model,
    graphUrl: `http://127.0.0.1:${graphPort}`,
    modelUrl: `http://127.0.0.1:${modelPort}/v1`,
    close: () => Promise.all([graph, models].map((s) => new Promise((r) => (s.closeAllConnections?.(), s.close(r))))),
  };
}
