import { glbOf, report, taggedWith, VARS, wordsOrHelp, workfilesOf } from './report.mjs';
import { glassMaterial, isSeeThrough } from './rules.mjs';

const HELP = `glass.mjs [kit/model ...]

Checks see-through glass against glass in lint/variables.json, read from the
workfiles. A model tagged with glass.tag has its glass in parts named
glass.name, nothing else in those parts, and one material with exactly the
settings of glass.material; only doubleSided may differ per model. A model
without the tag has no see-through part. Smoke is left out.
Which kinds may carry it is G36 in lint/measures.json (seethrough on the kind
in lint/kinds.json). Fix the settings with node tools/edit/material/see-through.mjs --all.`;

const { tag, name } = VARS.glass;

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

const tagged = taggedWith(tag);
const models = workfilesOf(wordsOrHelp(HELP));
const findings = models.flatMap((m) => findingsOf(glbOf(m), tagged.has(m.id)).map((text) => ({ level: 'error', id: m.id, text })));
report(findings, `${models.length} checked`);
