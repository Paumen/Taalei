import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, readAccessor } from '../catalog/tools/glb.mjs';
import { read, VARS, printTally, widthsOf } from './report.mjs';
import { idUnder } from './rules.mjs';

const HELP = `flat.mjs [kit/model ...]

Checks S6: a model does not read flat. Warns when every colour band on a model
is one flat tone, so no band runs light to dark over at least flat.minTone of
its height. One band with a gradient is enough to pass. Read from the workfiles.
Settings are under flat in lint/variables.json. Set a gradient with
node tools/edit/colour/v-profile.mjs.`;

const only = process.argv.slice(2);
if (only.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { minTone, exemptTags, exemptKinds } = VARS.flat;
const { cols, rows } = VARS.golden.atlas;
const NAMES = new Map(Object.entries(read(VARS.materials).bands).map(([name, cell]) => [cell, name]));

function tonesOf(glb) {
  const tones = new Map();
  for (const mesh of glb.json.meshes) for (const p of mesh.primitives) {
    if (!glb.json.materials?.[p.material]?.pbrMetallicRoughness?.baseColorTexture) continue;
    const uv = readAccessor(glb, p.attributes.TEXCOORD_0).data;
    const index = p.indices === undefined ? Array.from({ length: uv.length / 2 }, (_, i) => i) : readAccessor(glb, p.indices).data;
    for (let t = 0; t + 2 < index.length; t += 3) {
      const corners = [index[t], index[t + 1], index[t + 2]];
      const [u, v] = [0, 1].map((k) => corners.reduce((s, i) => s + uv[2 * i + k], 0) / 3);
      const cell = `${Math.floor(u * cols)},${Math.floor(v * rows)}`;
      const tone = tones.get(cell) ?? { low: Infinity, high: -Infinity };
      for (const i of corners) {
        tone.low = Math.min(tone.low, uv[2 * i + 1] * rows);
        tone.high = Math.max(tone.high, uv[2 * i + 1] * rows);
      }
      tones.set(cell, tone);
    }
  }
  return tones;
}

const findings = [];
let checked = 0;
for (const m of read(VARS.models).models) {
  const id = `${m.kit}/${m.name}`;
  if (only.length && !only.includes(id)) continue;
  if ((m.tags ?? []).some((t) => exemptTags.includes(t)) || exemptKinds.some((k) => idUnder(m.kind, k))) continue;
  checked++;
  const tones = tonesOf(readGlb(join(ROOT, VARS.golden.workfiles, m.kit, `${m.name}.glb`)));
  if (!tones.size || [...tones.values()].some(({ low, high }) => high - low >= minTone)) continue;
  findings.push({ level: 'warning', id, kit: m.kit, kind: m.kind, bands: [...tones.keys()].map((c) => NAMES.get(c) ?? c).join(' ') });
}

findings.sort((a, b) => a.id.localeCompare(b.id));
const w = widthsOf(findings, ['id', 'kind']);
for (const f of findings) console.log(`${f.level}  ${f.id.padEnd(w.id)}  ${f.kind.padEnd(w.kind)}  no gradient in ${f.bands}`);
printTally(findings, 'kit');
console.log(`\n${checked} checked, ${findings.length} warnings, 0 errors`);
