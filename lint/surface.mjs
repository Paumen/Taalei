import { sub, cross, len } from '../catalog/tools/glb.mjs';
import { glbOf, modelsOf, primitivesOf, read, report, VARS, wordsOrHelp } from './report.mjs';
import { buildKindFields } from './rules.mjs';

const HELP = `surface.mjs [kit/model ...]

Checks G33: the seat, mattress or top of furniture sits at the height its kind
sets as surface in lint/kinds.json, read from the workfiles. The deepest kind
that sets it is read; 0 means not checked.
A model passes when the faces that look up (surface.minUp) within
surface.tolerance of that height hold at least surface.minShare of the area of its largest level.
Levels are 0.01 high. The largest level is printed for a model that fails.
Settings are under surface in lint/variables.json.`;

const { tolerance, minShare, minUp, exemptTags, exemptModels } = VARS.surface;
const FIELDS = buildKindFields(read(VARS.kinds));
const STEP = 0.01;
const wantedOf = (m) => FIELDS.get(m.kind)?.surface?.value;

function facesUp(glb) {
  const faces = [];
  let floor = Infinity;
  for (const { points, triangles } of primitivesOf(glb)) {
    for (const v of points) floor = Math.min(floor, v[1]);
    for (const corners of triangles) {
      const [a, b, c] = corners.map((i) => points[i]);
      const n = cross(sub(b, a), sub(c, a));
      const size = len(n);
      if (size && n[1] / size > minUp) faces.push({ y: (a[1] + b[1] + c[1]) / 3, area: size / 2 });
    }
  }
  return faces.map(({ y, area }) => ({ y: y - floor, area }));
}

const models = modelsOf(wordsOrHelp(HELP))
  .filter((m) => wantedOf(m) && !exemptModels.includes(m.id) && !m.tags.some((t) => exemptTags.includes(t)));
const findings = models.flatMap((m) => {
  const wanted = wantedOf(m);
  const faces = facesUp(glbOf(m));
  const levels = new Map();
  for (const { y, area } of faces) {
    const level = Math.round(y / STEP);
    levels.set(level, (levels.get(level) ?? 0) + area);
  }
  const [main, most] = [...levels].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  const near = faces.reduce((s, f) => s + (Math.abs(f.y - wanted) <= tolerance + 1e-6 ? f.area : 0), 0);
  if (most && near >= minShare * most) return [];
  return [{ level: 'warning', id: m.id, kind: m.kind, text: `main surface at ${(main * STEP).toFixed(2)}, wants ${wanted} ± ${tolerance}` }];
});
report(findings, `${models.length} checked`);
