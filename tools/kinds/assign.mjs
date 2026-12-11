import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = join(ROOT, 'catalog/data/tags.json');
const pairs = process.argv.slice(2).filter((a) => a.includes('=')).map((a) => a.split('='));
if (!pairs.length) {
  console.log(`assign.mjs kit/model=kind [...]

Gives catalogue models another kind in catalog/data/tags.json.`);
  process.exit(1);
}
const data = JSON.parse(readFileSync(FILE, 'utf8'));
const kinds = data.tags.filter((t) => t.type === 'kind');
for (const [model, kind] of pairs) {
  const to = kinds.find((t) => t.id === kind);
  if (!to) throw new Error(`${kind} is not a kind`);
  const from = kinds.filter((t) => t.models?.includes(model));
  if (!from.length) throw new Error(`${model} has no kind`);
  for (const t of from) t.models = t.models.filter((m) => m !== model);
  to.models = [...(to.models ?? []), model];
  console.log(`${model}: ${from.map((t) => t.id).join(', ')} → ${kind}`);
}
writeFileSync(FILE, JSON.stringify(data, null, 1) + '\n');
