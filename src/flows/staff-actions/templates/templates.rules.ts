import type { MetaMessageTemplate } from '../../../integrations/whatsapp/whatsapp.types.js';
import { TEMPLATE_CATALOG } from '../../../domain/whatsapp/templates/catalog.rules.js';
import { isWordingName } from '../../../domain/whatsapp/templates/wording.rules.js';

export interface TemplateParam {
  index: number;
  label: string;
  placeholder: string;
  example?: string;
}

/**
 * The `{{n}}` parameters of a template body, each with what it stands for. `order` names the variable behind each
 * number for a wording of the studio's own; an original takes them in the catalog's order.
 */
export function parseTemplateParameters(
  templateName: string,
  bodyText: string,
  exampleBodyText?: string[],
  order?: readonly string[],
): TemplateParam[] {
  const matches = bodyText.match(/\{\{(\d+)\}\}/g) || [];
  const uniqueIndexes = Array.from(
    new Set(matches.map((m) => parseInt(m.replace(/\D/g, ''), 10))),
  ).sort((a, b) => a - b);

  const variables = TEMPLATE_CATALOG[templateName]?.variables;

  return uniqueIndexes.map((idx, i) => {
    const variable = order ? variables?.find((v) => v.key === order[i]) : variables?.[i];
    const label = variable?.label || `פרמטר {{${idx}}}`;
    const example = exampleBodyText?.[i];
    const placeholder = example ? `למשל: ${example}` : `ערך עבור {{${idx}}}`;
    return {
      index: idx,
      label,
      placeholder,
      example,
    };
  });
}

/** A wording of the studio's own, as far as the list of templates needs to know it. */
export interface WordingOnMeta {
  templateKey: string;
  language: string;
  metaName: string;
  inUse: boolean;
  variables: readonly string[];
}

export interface SendableTemplate {
  id: string;
  /** The name to send it by. */
  name: string;
  /** The template of the catalog it is a wording of; its own name for any other template. */
  key: string;
  /** The studio's own wording, approved in place of the original. */
  custom: boolean;
  displayName: string;
  description: string;
  language: string;
  category: string;
  status: string;
  step: number | null;
  bodyText: string;
  params: TemplateParam[];
}

/**
 * What staff may send now, out of what Meta approved: one text per template and language. A wording of the studio's
 * own is listed only while it is the one in use, under the name and step of its template, and then the original it
 * replaced is left out (BC-101).
 */
export function sendableTemplates(approved: readonly MetaMessageTemplate[], wordings: readonly WordingOnMeta[]): SendableTemplate[] {
  const byMetaName = new Map(wordings.map((w) => [w.metaName, w]));
  const replaced = new Set(wordings.filter((w) => w.inUse).map((w) => `${w.templateKey}:${w.language}`));
  const keys = Object.keys(TEMPLATE_CATALOG);
  const out: SendableTemplate[] = [];
  for (const tpl of approved) {
    if (shouldExcludeTemplate({ name: tpl.name, language: tpl.language })) continue;
    const wording = byMetaName.get(tpl.name);
    if (wording ? !wording.inUse : isWordingName(tpl.name, keys) || replaced.has(`${tpl.name}:${tpl.language}`)) continue;
    const key = wording?.templateKey ?? tpl.name;
    const known = TEMPLATE_CATALOG[key];
    const body = tpl.components?.find((c) => c.type === 'BODY');
    const bodyText = body?.text || '';
    out.push({
      id: tpl.id || tpl.name,
      name: tpl.name,
      key,
      custom: Boolean(wording),
      displayName: known?.label || tpl.name.replace(/_/g, ' '),
      description: known?.description || `תבנית מאושרת Meta (${tpl.category})`,
      language: tpl.language,
      category: tpl.category,
      status: tpl.status,
      step: known?.step ?? null,
      bodyText,
      params: parseTemplateParameters(key, bodyText, body?.example?.body_text?.[0], wording?.variables),
    });
  }
  return out;
}

/** Names the bot no longer sends (reworded as Utility under new names, 2026-12-16); they still sit on the dev account. */
const RETIRED_TEMPLATES = new Set([
  'hold_expired',
  'waitlist_offer',
  'waitlist_removed',
  'waitlist_expired',
]);

/**
 * Determines whether a WhatsApp message template should be excluded from the CRM
 * (e.g. Meta default sample templates, hello_world, or templates with en_US language).
 */
export function shouldExcludeTemplate(template: {
  name?: string;
  language?: string;
}): boolean {
  const lang = (template.language || '').toLowerCase().trim().replace('-', '_');
  // Exclude en_US templates (Meta default sample templates created automatically)
  if (lang === 'en_us' || lang.includes('en_us')) {
    return true;
  }

  const name = (template.name || '').toLowerCase().trim();
  if (RETIRED_TEMPLATES.has(name)) return true;
  if (
    name.startsWith('sample_') ||
    name.startsWith('sample-') ||
    name === 'sample' ||
    name === 'hello_world' ||
    name.includes('_sample_')
  ) {
    return true;
  }

  return false;
}

/**
 * Backward-compatible helper for checking template exclusion.
 */
export function isMetaSampleTemplate(
  templateName: string,
  language?: string,
): boolean {
  return shouldExcludeTemplate({ name: templateName, language });
}
