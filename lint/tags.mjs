import { read, VARS, widthsOf } from './report.mjs';
import { idUnder } from './rules.mjs';

const HELP = `tags.mjs

Checks tags and variant groups against the models.
T05       every model tagged special has a reason under reasons of that tag in
          catalog/data/tags.json, and every reason a tagged model. An error.
T13       a model's size is within grid.tolerance of its grid tag. Two numbers
          are width × depth on grid.flatKinds and width × height elsewhere,
          three are width × depth × height, h is the height. A warning.
D08, D09  a material or recolour group holds one kind. A warning.
Settings are grid and variantTypes in lint/variables.json.`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const { models, variants } = read(VARS.models);
const byId = new Map(models.map((m) => [`${m.kit}/${m.name}`, m]));
const findings = [];
const add = (level, rule, id, text) => findings.push({ level, rule, id, text });

const special = read('catalog/data/tags.json').tags.find((t) => t.id === 'special');
for (const id of special.models) if (!special.reasons[id]) add('error', 'T05', id, 'special without a reason');
for (const id of Object.keys(special.reasons)) if (!special.models.includes(id)) add('error', 'T05', id, 'a reason, but not special');

const { tolerance, flatKinds } = VARS.grid;
let gridded = 0;
for (const [id, m] of byId) {
  const tag = (m.tags ?? []).find((t) => t.startsWith('grid-'));
  if (!tag) continue;
  gridded++;
  const steps = tag.slice('grid-'.length).replace('h', '').split('x').map((n) => Number(n.replace('-', '.')));
  const [w, d, high] = m.wdh;
  const [long, short] = [Math.max(w, d), Math.min(w, d)];
  const size = tag.startsWith('grid-h') ? [high]
    : steps.length === 3 ? [long, short, high]
      : flatKinds.some((k) => idUnder(m.kind, k)) ? [long, short] : [long, high];
  if (steps.length === 3 || size[1] === short) steps.splice(0, 2, Math.max(steps[0], steps[1]), Math.min(steps[0], steps[1]));
  if (size.some((v, i) => Math.abs(v - steps[i]) > tolerance * steps[i] + 1e-9)) {
    add('warning', 'T13', id, `${tag}, but measures ${size.map((v) => v.toFixed(2)).join(' × ')}`);
  }
}

const groups = variants.filter((g) => VARS.variantTypes[g.type]);
for (const g of groups) {
  const kinds = [...new Set(g.members.map((id) => byId.get(id)?.kind))];
  if (kinds.length > 1) add('warning', VARS.variantTypes[g.type], g.id, `one group, ${kinds.length} kinds: ${kinds.join(', ')}`);
}

const w = widthsOf(findings, ['id']);
for (const f of findings) console.log(`${f.level.padEnd(7)}  ${f.rule}  ${f.id.padEnd(w.id)}  ${f.text}`);
const errors = findings.filter((f) => f.level === 'error').length;
console.log(`\n${special.models.length} special, ${gridded} on the grid, ${groups.length} groups checked, ${findings.length - errors} warnings, ${errors} errors`);
process.exitCode = errors ? 1 : 0;
