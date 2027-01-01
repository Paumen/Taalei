import { join, dirname, resolve } from 'node:path';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readGlb } from '../catalog/tools/glb.mjs';
import { read, VARS } from './report.mjs';
import { glassMaterial, isSeeThrough } from './rules.mjs';

const HELP = `glass.mjs

Checks see-through glass against glass in lint/variables.json, read from the
workfiles. A model tagged with glass.tag has its glass in parts named
glass.name, nothing else in those parts, and one material with exactly the
settings of glass.material; only doubleSided may differ per model. A model
without the tag has no see-through part. Smoke is left out.
Which kinds may carry it is G36 in lint/measures.json (seethrough on the kind
in lint/kinds.json). Fix the settings with node tools/edit/material/see-through.mjs --all.`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { tag, name } = VARS.glass;
const DIR = join(ROOT, VARS.golden.workfiles);
const tagged = new Set(read('catalog/data/tags.json').tags.find((t) => t.id === tag).models);

function findingsOf({ json }, hasTag) {
  const out = [];
  const materials = json.materials ?? [];
  const glass = materials.filter(isSeeThrough);
  if (glass.length && !hasTag) out.push(`see-through, but not tagged ${tag}`);
  if (!glass.length && hasTag) out.push(`tagged ${tag}, but nothing is see-through`);
  if (glass.length > 1) out.push(`${glass.length} see-through materials, not 1`);
  for (const m of glass) {
    const wanted = glassMaterial(VARS, m.doubleSided ?? false);
    const same = Object.keys({ ...m, ...wanted }).every((k) => JSON.stringify(m[k] ?? false) === JSON.stringify(wanted[k] ?? false));
    if (!same) out.push(`material ${m.name} differs from glass in lint/variables.json`);
  }
  for (const node of json.nodes ?? []) {
    if (node.mesh === undefined) continue;
    const clear = json.meshes[node.mesh].primitives.map((p) => isSeeThrough(materials[p.material]));
    if (clear.some(Boolean) && node.name !== name) out.push(`see-through glass in ${node.name}, not in a part named ${name}`);
    if (glass.length && node.name === name && !clear.every(Boolean)) out.push(`part ${name} holds more than see-through glass`);
  }
  return out;
}

let checked = 0;
let errors = 0;
for (const kit of readdirSync(DIR).sort()) {
  for (const file of readdirSync(join(DIR, kit)).filter((f) => f.endsWith('.glb')).sort()) {
    const id = `${kit}/${file.slice(0, -4)}`;
    checked++;
    for (const text of findingsOf(readGlb(join(DIR, kit, file)), tagged.has(id))) {
      errors++;
      console.log(`error  ${id}  ${text}`);
    }
  }
}
console.log(`\n${checked} checked, ${tagged.size} see-through, ${errors} errors`);
process.exitCode = errors ? 1 : 0;
