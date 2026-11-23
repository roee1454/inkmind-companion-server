// Module-level import graph of src/: who imports whom, cycles, and the biggest files.
// Run: node scripts/dep-graph.mjs [--files]
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';

const root = resolve('src');
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? (n === 'generated' ? [] : walk(p)) : p.endsWith('.ts') && !p.endsWith('.spec.ts') ? [p] : []; });
const files = walk(root);
const unit = (f) => { const r = relative(root, f).split('/'); return r[0] === 'modules' ? `modules/${r[1]}` : r.length > 1 ? r.slice(0, 2).join('/') : r[0]; };
const edges = new Map();
for (const f of files) {
  const from = unit(f);
  for (const m of readFileSync(f, 'utf8').matchAll(/from '(\.[^']+)\.js'/g)) {
    const to = unit(resolve(dirname(f), m[1] + '.ts'));
    if (to === from) continue;
    if (!edges.has(from)) edges.set(from, new Map());
    edges.get(from).set(to, (edges.get(from).get(to) ?? 0) + 1);
  }
}
for (const [from, tos] of [...edges].sort()) console.log(`${from} -> ${[...tos].map(([t, n]) => `${t}(${n})`).join(', ')}`);
// two-way edges
console.log('\nTWO-WAY:');
for (const [a, tos] of edges) for (const [b] of tos) if (a < b && edges.get(b)?.has(a)) console.log(`  ${a} <-> ${b}`);
// larger cycles (strongly connected groups of modules, Tarjan)
{
  let index = 0;
  const stack = [], meta = new Map(), groups = [];
  const visit = (v) => {
    const m = { index: index, low: index, on: true }; index++;
    meta.set(v, m); stack.push(v);
    for (const w of edges.get(v)?.keys() ?? []) {
      if (!meta.has(w)) { visit(w); m.low = Math.min(m.low, meta.get(w).low); }
      else if (meta.get(w).on) m.low = Math.min(m.low, meta.get(w).index);
    }
    if (m.low === m.index) {
      const g = [];
      for (let w; w !== v;) { w = stack.pop(); meta.get(w).on = false; g.push(w); }
      if (g.length > 1) groups.push(g.sort());
    }
  };
  for (const v of edges.keys()) if (!meta.has(v)) visit(v);
  console.log('\nCYCLE GROUPS:');
  for (const g of groups) console.log(`  ${g.join(', ')}`);
}
if (process.argv.includes('--files')) {
  console.log('\nLARGEST FILES:');
  for (const f of files.map((f) => [readFileSync(f, 'utf8').split('\n').length, relative(root, f)]).sort((x, y) => y[0] - x[0]).slice(0, 40)) console.log(`  ${f[0]}  ${f[1]}`);
}
