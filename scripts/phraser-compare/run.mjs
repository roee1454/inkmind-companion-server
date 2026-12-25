// Words cases.json with today's bot and with the new guide, by model and effort, and writes results.json.
// Needs only Node and ANTHROPIC_API_KEY in the environment:
//   node --env-file=<file with the key> scripts/phraser-compare/run.mjs
// It stops before any call that could take the total over CAP_USD, and never prints the key.
import { readFileSync, writeFileSync } from 'node:fs';

const CAP_USD = 0.4;
const MAX_TOKENS = 2000;
const here = (file) => new URL(file, import.meta.url);
const key = process.env.ANTHROPIC_API_KEY;
if (!key) {
  console.error('ANTHROPIC_API_KEY is not set');
  process.exit(1);
}
const { base, prompts, cases } = JSON.parse(
  readFileSync(here('cases.json'), 'utf8'),
);

// USD per million tokens; cache writes are the five-minute kind (1.25 times the input price).
const PRICE = {
  'claude-haiku-5-5': { in: 0.1, out: 0.5, read: 0.01 },
  'claude-sonnet-5-6': { in: 2, out: 10, read: 0.1 },
  'claude-opus-5-6': { in: 4, out: 20, read: 0.2 },
};
const ARMS = [
  { arm: 'today-low', model: 'claude-haiku-5-5', guide: 'old', effort: 'low' },
  {
    arm: 'today-medium',
    model: 'claude-haiku-5-5',
    guide: 'old',
    effort: 'medium',
  },
  { arm: 'haiku-low', model: 'claude-haiku-5-5', guide: 'new', effort: 'low' },
  {
    arm: 'haiku-medium',
    model: 'claude-haiku-5-5',
    guide: 'new',
    effort: 'medium',
  },
  { arm: 'sonnet', model: 'claude-sonnet-5-6', guide: 'new', effort: 'low' },
  { arm: 'opus', model: 'claude-opus-5-6', guide: 'new', effort: 'low' },
];
const TOPICS = [
  'parking',
  'what_to_bring',
  'location_access',
  'studio_policy',
  'aftercare',
  'artist',
  'other',
  'health',
  'private_data',
];
const MARK = {
  type: 'object',
  additionalProperties: false,
  required: ['question', 'topic'],
  properties: {
    question: { type: 'string' },
    topic: { type: 'string', enum: TOPICS },
  },
};
const schema = (guide) => ({
  type: 'object',
  additionalProperties: false,
  required: [guide === 'old' ? 'message' : 'messages', 'parked'],
  properties: {
    ...(guide === 'old'
      ? { message: { type: 'string' } }
      : { messages: { type: 'array', items: { type: 'string' } } }),
    parked: { anyOf: [{ type: 'array', items: MARK }, { type: 'null' }] },
  },
});

let spent = 0;
const results = [];
function save() {
  writeFileSync(
    here('results.json'),
    JSON.stringify({ spentUsd: Number(spent.toFixed(4)), results }, null, 1) +
      '\n',
  );
}

function request({ model, guide, effort }, input) {
  return {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: MAX_TOKENS,
      system: [
        {
          type: 'text',
          text: prompts[guide],
          cache_control: { type: 'ephemeral' },
        },
        { type: 'text', text: base },
      ],
      messages: [{ role: 'user', content: input }],
      output_config: {
        effort,
        format: { type: 'json_schema', schema: schema(guide) },
      },
    }),
  };
}

/** Runs one model over every case. False when the cap was reached. */
async function runArm(setup) {
  const { arm, model, guide } = setup;
  const p = PRICE[model];
  for (const c of cases) {
    const input = c.input[guide];
    const bytes = Buffer.byteLength(prompts[guide] + base + input);
    const most = (bytes * p.in * 1.25 + MAX_TOKENS * p.out) / 1e6;
    if (spent + most > CAP_USD) {
      console.log(
        arm,
        c.id,
        'not sent: it could pass the cap of',
        CAP_USD,
        'USD',
      );
      return false;
    }
    const started = Date.now();
    const res = await fetch(
      'https://api.anthropic.com/v1/messages',
      request(setup, input),
    );
    const body = await res.json();
    if (!res.ok) {
      const error = `${res.status} ${body.error?.message ?? ''}`;
      console.log(arm, c.id, 'failed:', error);
      results.push({ arm, id: c.id, error });
      save();
      // A refused request (a wrong field, no credit) would be refused for every case of this model.
      if (res.status < 500 && res.status !== 429) return true;
      continue;
    }
    const u = body.usage;
    const fresh =
      u.input_tokens * p.in +
      (u.cache_creation_input_tokens ?? 0) * p.in * 1.25;
    const costUsd =
      (fresh +
        (u.cache_read_input_tokens ?? 0) * p.read +
        u.output_tokens * p.out) /
      1e6;
    spent += costUsd;
    let out = null;
    if (body.stop_reason === 'end_turn') {
      const text = body.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text);
      out = JSON.parse(text.join(''));
    }
    results.push({
      arm,
      id: c.id,
      model: body.model,
      stop: body.stop_reason,
      messages: out ? (out.messages ?? [out.message]) : null,
      parked: out?.parked ?? null,
      ms: Date.now() - started,
      usage: u,
      costUsd,
    });
    save();
    console.log(
      arm,
      c.id,
      'ok',
      Date.now() - started,
      'ms, total USD',
      spent.toFixed(4),
    );
  }
  return true;
}

for (const arm of ARMS) if (!(await runArm(arm))) break;
save();
console.log(
  'done:',
  results.filter((r) => r.messages).length,
  'messages, total USD',
  spent.toFixed(4),
);
