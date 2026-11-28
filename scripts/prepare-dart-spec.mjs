// Writes build/openapi-dart.json: openapi.json minus the constructs the dart-dio generator turns into code that does
// not compile (checked with generator v7.12.0). Nothing the app needs is lost: the server validates every value.
// - `default`: becomes a non-const enum default in a constructor; the server applies defaults itself.
// - `propertyNames`: not in OpenAPI 3.0 (the Zod records add it).
// - unions of primitives (`string | number | boolean | string[]`, `"" | uri`): become one `string`, or free-form JSON.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const spec = JSON.parse(readFileSync('openapi.json', 'utf8'));

const isPrimitiveBranch = (b) =>
  b &&
  typeof b === 'object' &&
  !b.$ref &&
  b.type !== 'object' &&
  (b.type !== 'array' || !b.items?.$ref);

function walk(node) {
  if (Array.isArray(node)) return node.forEach(walk);
  if (!node || typeof node !== 'object') return;
  delete node.default;
  delete node.propertyNames;
  for (const key of ['anyOf', 'oneOf']) {
    const branches = node[key];
    if (Array.isArray(branches) && branches.every(isPrimitiveBranch)) {
      delete node[key];
      if (branches.every((b) => b.type === 'string')) {
        node.type = 'string';
        if (branches.some((b) => b.format === 'uri')) node.format = 'uri';
      } // otherwise free-form: no type at all
    }
  }
  Object.values(node).forEach(walk);
}
walk(spec);

mkdirSync('build', { recursive: true });
writeFileSync('build/openapi-dart.json', JSON.stringify(spec));
console.log('build/openapi-dart.json written');
