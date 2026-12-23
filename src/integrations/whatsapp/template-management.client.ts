/**
 * The account's message templates on Meta: read them all, send a new one for review, delete one. Apart from the
 * sending client because it talks to the business account, not the phone number, and needs the
 * `whatsapp_business_management` permission.
 */
import { GRAPH_BASE, throwGraphError } from './whatsapp.client.js';
import type { MetaMessageTemplate, WhatsAppCredentials } from './whatsapp.types.js';

export interface NewTemplate {
  name: string;
  language: string;
  category: 'UTILITY';
  /** The body with `{{1}}`, `{{2}}` parameters. */
  text: string;
  /** A sample value for each parameter, in order: Meta's reviewers read the body with them. */
  examples: string[];
}

export interface CreatedTemplate {
  id: string;
  status: string;
  /** What Meta filed it under, which may differ from what was asked for. */
  category: string;
}

const PAGE_LIMIT = 20;
const TIMEOUT_MS = 20_000;

export function createTemplateManagementClient(creds: WhatsAppCredentials & { businessAccountId: string }) {
  const graphBase = creds.graphUrl ?? GRAPH_BASE;
  const authHeader = { Authorization: `Bearer ${creds.accessToken}` };
  const templatesUrl = `${graphBase}/${creds.businessAccountId}/message_templates`;

  return {
    /** Every template of the account, whatever its status. */
    async list(): Promise<MetaMessageTemplate[]> {
      const all: MetaMessageTemplate[] = [];
      let url: string | undefined = `${templatesUrl}?fields=id,name,status,category,language,components,rejected_reason&limit=100`;
      for (let page = 0; url && page < PAGE_LIMIT; page++) {
        const res: Response = await fetch(url, { headers: authHeader, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!res.ok) await throwGraphError(res);
        const data = (await res.json()) as { data?: MetaMessageTemplate[]; paging?: { next?: string } };
        all.push(...(data.data ?? []));
        url = data.paging?.next;
      }
      return all;
    },

    /** Sends a new template to Meta's review. Without `allow_category_change`, as Meta may refuse a wrong category. */
    async create(template: NewTemplate): Promise<CreatedTemplate> {
      const res = await fetch(templatesUrl, {
        method: 'POST',
        headers: { ...authHeader, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: template.name,
          language: template.language,
          category: template.category,
          components: [
            {
              type: 'BODY',
              text: template.text,
              ...(template.examples.length ? { example: { body_text: [template.examples] } } : {}),
            },
          ],
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) await throwGraphError(res);
      const data = (await res.json()) as { id?: string; status?: string; category?: string };
      return { id: data.id ?? '', status: data.status ?? 'PENDING', category: data.category ?? template.category };
    },

    /** Deletes one template (one language of one name). Meta keeps delivering what was already sent with it. */
    async remove(id: string, name: string): Promise<void> {
      const res = await fetch(`${templatesUrl}?hsm_id=${encodeURIComponent(id)}&name=${encodeURIComponent(name)}`, {
        method: 'DELETE',
        headers: authHeader,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) await throwGraphError(res);
    },
  };
}

export type TemplateManagementClient = ReturnType<typeof createTemplateManagementClient>;
