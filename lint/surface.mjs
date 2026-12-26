import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, readAccessor, worldMatrices, sub, cross, len } from '../catalog/tools/glb.mjs';
import { read, VARS, printTally, widthsOf } from './report.mjs';
import { buildKindFields } from './rules.mjs';

const HELP = `surface.mjs [kit/model ...]

Checks G33: the seat, mattress or top of furniture sits at the height its kind
sets as surface in lint/kinds.json, read from the workfiles. The deepest kind
that sets it is read; 0 means not checked.
A model passes when the faces that look up (surface.minUp) within
surface.tolerance of that height hold at least surface.minShare of the area of its largest level.
Levels are 0.01 high. The largest level is printed for a model that fails.
Settings are under surface in lint/variables.json.`;

const only = process.argv.slice(2);
if (only.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { tolerance, minShare, minUp, exemptTags, exemptModels } = VARS.surface;
const FIELDS = buildKindFields(read(VARS.kinds));
const STEP = 0.01;

function facesUp(glb) {
  const world = worldMatrices(glb.json);
  const faces = [];
  let floor = Infinity;
  glb.json.nodes.forEach((node, ni) => {
    if (node.mesh === undefined) return;
    const w = world[ni];
    for (const p of glb.json.meshes[node.mesh].primitives) {
      const pos = readAccessor(glb, p.attributes.POSITION).data;
      const at = Array.from({ length: pos.length / 3 }, (_, i) => {
        const [x, y, z] = pos.subarray(3 * i, 3 * i + 3);
        return [0, 1, 2].map((a) => w[a] * x + w[a + 4] * y + w[a + 8] * z + w[a + 12]);
      });
      for (const v of at) floor = Math.min(floor, v[1]);
      const index = p.indices === undefined ? at.map((_, i) => i) : readAccessor(glb, p.indices).data;
      for (let t = 0; t + 2 < index.length; t += 3) {
        const [a, b, c] = [at[index[t]], at[index[t + 1]], at[index[t + 2]]];
        const n = cross(sub(b, a), sub(c, a));
        const size = len(n);
        if (size && n[1] / size > minUp) faces.push({ y: (a[1] + b[1] + c[1]) / 3, area: size / 2 });
      }
    }
  });
  return faces.map(({ y, area }) => ({ y: y - floor, area }));
}

const findings = [];
let checked = 0;
for (const m of read(VARS.models).models) {
  const id = `${m.kit}/${m.name}`;
  const wanted = FIELDS.get(m.kind)?.surface?.value;
  if (!wanted || exemptModels.includes(id) || (only.length && !only.includes(id))) continue;
  if ((m.tags ?? []).some((t) => exemptTags.includes(t))) continue;
  checked++;
  const faces = facesUp(readGlb(join(ROOT, VARS.golden.workfiles, m.kit, `${m.name}.glb`)));
  const levels = new Map();
  for (const { y, area } of faces) {
    const level = Math.round(y / STEP);
    levels.set(level, (levels.get(level) ?? 0) + area);
  }
  const [main, most] = [...levels].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  const near = faces.reduce((s, f) => s + (Math.abs(f.y - wanted) <= tolerance + 1e-6 ? f.area : 0), 0);
  if (most && near >= minShare * most) continue;
  findings.push({ level: 'warning', id, kit: m.kit, kind: m.kind, found: (main * STEP).toFixed(2), wanted });
}

findings.sort((a, b) => a.id.localeCompare(b.id));
const w = widthsOf(findings, ['id', 'kind']);
for (const f of findings) {
  console.log(`${f.level}  ${f.id.padEnd(w.id)}  ${f.kind.padEnd(w.kind)}  main surface at ${f.found}, wants ${f.wanted} ± ${tolerance}`);
}
printTally(findings, 'kit');
console.log(`\n${checked} checked, ${findings.length} warnings, 0 errors`);
