// Scenarios: one file each in scenarios/, a named chain of steps that may need other scenarios first.
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const DIR = fileURLToPath(new URL('../scenarios/', import.meta.url));

/**
 * `steps` run in order and share `ctx`; the first failing step ends the scenario and skips what needs it.
 * A step is a function, or `{ run, knownBug: 'what is wrong' }` for a defect that exists today: it is reported
 * as KNOWN while it fails and fails the run once it passes, so the marker cannot outlive the fix.
 */
export const defineScenario = (scenario) => scenario;

export async function loadScenarios() {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.mjs') && !f.startsWith('_'));
  const all = [];
  for (const f of files) {
    const s = (await import(join(DIR, f))).default;
    const name = f.slice(0, -4);
    if (!s || s.name !== name) throw new Error(`scenarios/${f}: default export must be defineScenario({ name: '${name}', ... })`);
    all.push({ needs: [], order: 100, ...s });
  }
  all.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  for (const s of all)
    for (const n of s.needs) {
      const need = all.find((x) => x.name === n);
      if (!need) throw new Error(`scenario "${s.name}" needs "${n}", which does not exist`);
      if (need.order >= s.order) throw new Error(`scenario "${s.name}" (order ${s.order}) needs "${n}" (order ${need.order}): a need must have a lower order`);
    }
  return all;
}

/** `targets` and everything they need, in run order. No targets means all of them. */
export function selectScenarios(all, targets) {
  if (!targets?.length) return all;
  const wanted = new Set();
  const add = (name) => {
    const s = all.find((x) => x.name === name);
    if (!s) throw new Error(`no scenario "${name}". Known: ${all.map((x) => x.name).join(', ')}`);
    if (wanted.has(name)) return;
    wanted.add(name);
    s.needs.forEach(add);
  };
  targets.forEach(add);
  return all.filter((s) => wanted.has(s.name));
}
