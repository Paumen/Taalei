import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, readAccessor, worldMatrices, sub, cross, len } from '../catalog/tools/glb.mjs';
import { read, VARS, printTally, widthsOf } from './report.mjs';

const HELP = `twine.mjs [kit/model ...]

Checks style guide §5.4, rope: a model tagged with twine.tag has parts in the twine band, and its
rope stripes show. A triangle whose corners all sit on one spot of the band is
one flat tone, without stripes. Error when the model has no twine, or when more
than twine.maxFlat of its twine surface is flat. Read from the workfiles, sets
included. Settings are under twine in lint/variables.json.
Whether every rope part is in twine is not checked. Set the stripes with
node tools/edit/material/twine-uv.mjs.`;

const only = process.argv.slice(2);
if (only.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { tag, band, minSpan, maxFlat } = VARS.twine;
const { cols, rows } = VARS.golden.atlas;
const CELL = read(VARS.materials).bands[band];

const spanOf = (values) => Math.max(...values) - Math.min(...values);

function twineOf(glb) {
  const { json } = glb;
  const matrices = worldMatrices(json);
  let total = 0;
  let flat = 0;
  json.nodes.forEach((node, n) => {
    if (node.mesh === undefined) return;
    const m = matrices[n];
    for (const p of json.meshes[node.mesh].primitives) {
      if (!json.materials?.[p.material]?.pbrMetallicRoughness?.baseColorTexture) continue;
      const uv = readAccessor(glb, p.attributes.TEXCOORD_0).data;
      const pos = readAccessor(glb, p.attributes.POSITION).data;
      const index = p.indices === undefined ? Array.from({ length: uv.length / 2 }, (_, i) => i) : readAccessor(glb, p.indices).data;
      const at = (i) => [0, 1, 2].map((k) => m[k] * pos[3 * i] + m[4 + k] * pos[3 * i + 1] + m[8 + k] * pos[3 * i + 2]);
      for (let t = 0; t + 2 < index.length; t += 3) {
        const corners = [index[t], index[t + 1], index[t + 2]];
        const us = corners.map((i) => uv[2 * i] * cols);
        const vs = corners.map((i) => uv[2 * i + 1] * rows);
        const [u, v] = [us, vs].map((s) => Math.floor((s[0] + s[1] + s[2]) / 3));
        if (`${u},${v}` !== CELL) continue;
        const [a, b, c] = corners.map(at);
        const area = len(cross(sub(b, a), sub(c, a))) / 2;
        total += area;
        if (spanOf(us) < minSpan && spanOf(vs) < minSpan) flat += area;
      }
    }
  });
  return { total, flat };
}

const findings = [];
let checked = 0;
for (const m of read(VARS.models).models) {
  const id = `${m.kit}/${m.name}`;
  if (only.length && !only.includes(id)) continue;
  if (!(m.tags ?? []).includes(tag)) continue;
  checked++;
  const { total, flat } = twineOf(readGlb(join(ROOT, VARS.golden.workfiles, m.kit, `${m.name}.glb`)));
  if (total && flat / total <= maxFlat) continue;
  const text = total ? `no stripes on ${Math.round((flat / total) * 100)}% of its ${band}` : `no ${band}`;
  findings.push({ level: 'error', id, kit: m.kit, kind: m.kind, text });
}

findings.sort((a, b) => a.id.localeCompare(b.id));
const w = widthsOf(findings, ['id', 'kind']);
for (const f of findings) console.log(`${f.level}  ${f.id.padEnd(w.id)}  ${f.kind.padEnd(w.kind)}  ${f.text}`);
printTally(findings, 'kit', { levels: false });
console.log(`\n${checked} checked, ${findings.length} errors`);
process.exitCode = findings.length ? 1 : 0;
