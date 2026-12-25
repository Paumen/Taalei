import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildChecks, withKindFields } from '../../lint/rules.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const [mode, file] = process.argv.slice(2);
if (!['snap', 'diff'].includes(mode) || !file) {
  console.log(`check.mjs snap <file> | diff <file>

snap writes, per catalogue model, its kind, lint findings and every rule its
kind resolves to. diff compares the catalogue now with a snap, ignoring kind
ids, and lists models whose findings or rules changed. Rebuild the catalogue
(node catalog/tools/build-catalog.mjs) before each.`);
  process.exit(1);
}

const read = (p) => JSON.parse(readFileSync(join(ROOT, p), 'utf8'));
const VARS = read('lint/variables.json');
const checks = buildChecks({ vars: VARS, kinds: read(VARS.kinds), materials: read(VARS.materials), measures: read(VARS.measures) });
const KIND = /(?<![\w-])[a-z]+(-[a-z0-9]+)*(?![\w-])/g;
const ROOTS = new Set(['obj', 'str', 'env', 'char', 'specials-symbol', 'specials-set']);
const norm = (text) => text.replace(KIND, (t) => (checks.limits.has(t) || ROOTS.has(t) ? 'K' : t));
const plain = (v) => norm(JSON.stringify(v, (k, x) => (k === 'from' ? undefined : x)));

const snap = () => Object.fromEntries(read('catalog/build/catalog.json').models.map((m) => {
  const k = m.kind;
  const fields = withKindFields({ kind: k }, checks.kindFields);
  delete fields.kind;
  return [`${m.kit}/${m.name}`, {
    kind: k,
    lint: plain((m.lint ?? []).map((f) => `${f.level} ${f.check} ${f.text}`).sort()),
    mark: plain(m.mark ?? []),
    rules: plain({
      limits: checks.limits.get(k), fields, scale: checks.scales.get(k)?.config,
      mat: checks.mat.get(k), bands: [...(checks.bands.get(k) ?? [])],
      palettes: checks.palettes.kindBands.filter((b) => k === b.kind || k.startsWith(`${b.kind}-`)).map((b) => [b.mat, b.bands]).sort(),
    }),
  }];
}));

if (mode === 'snap') {
  writeFileSync(file, JSON.stringify(snap()));
  console.log(`snap of ${Object.keys(snap()).length} models → ${file}`);
} else {
  const was = JSON.parse(readFileSync(file, 'utf8'));
  const now = snap();
  let moved = 0;
  const changed = [];
  for (const [id, w] of Object.entries(was)) {
    const n = now[id];
    if (!n) { changed.push(`${id}: gone`); continue; }
    if (n.kind !== w.kind) moved++;
    for (const part of ['lint', 'mark', 'rules']) {
      if (norm(w[part]) !== n[part]) changed.push(`${id} (${w.kind} → ${n.kind}) ${part}:\n   was ${w[part]}\n   now ${n[part]}`);
    }
  }
  for (const id of Object.keys(now)) if (!was[id]) changed.push(`${id}: new`);
  console.log(`${moved} models changed kind; ${changed.length} differences`);
  for (const c of changed.slice(0, 60)) console.log(c);
  process.exit(changed.length ? 1 : 0);
}
