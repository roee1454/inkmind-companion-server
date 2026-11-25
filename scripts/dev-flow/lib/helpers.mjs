// Small tools for scenario authors, added to every ctx.
import { createHmac } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { SECRETS } from './env.mjs';

/** A WhatsApp text message as Meta delivers it. `from` is digits only. */
export const inboundPayload = ({ id, from, text, name = 'Flow Lead' }) => ({
  object: 'whatsapp_business_account',
  entry: [
    {
      changes: [
        {
          field: 'messages',
          value: {
            contacts: [{ profile: { name }, wa_id: from }],
            messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }],
          },
        },
      ],
    },
  ],
});

export const signPayload = (payload, secret = SECRETS.appSecret) => {
  const raw = JSON.stringify(payload);
  return { raw, signature: `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}` };
};

let counter = 0;

export function helpers(http) {
  return {
    /** A customer writes to the studio's WhatsApp number, signed as Meta signs it. */
    async customerWrites({ from, text, name, id = `wamid.flow.${Date.now()}.${++counter}` }) {
      const { raw, signature } = signPayload(inboundPayload({ id, from, text, name }));
      await http.ok('POST', '/webhooks/whatsapp', { as: null, raw, headers: { 'x-hub-signature-256': signature } }, 200);
      return id;
    },

    /** Polls `fn` until it returns something truthy; throws with `what` after the timeout. */
    async waitFor(what, fn, { timeoutMs = 30_000, everyMs = 500 } = {}) {
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const value = await fn();
        if (value) return value;
        if (Date.now() > deadline) throw new Error(`timed out after ${timeoutMs} ms waiting for ${what}`);
        await sleep(everyMs);
      }
    },
  };
}
