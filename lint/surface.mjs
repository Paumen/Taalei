import { facesUp, glbOf, modelsOf, read, report, VARS, wordsOrHelp } from './report.mjs';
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

const models = modelsOf(wordsOrHelp(HELP))
  .filter((m) => wantedOf(m) && !exemptModels.includes(m.id) && !m.tags.some((t) => exemptTags.includes(t)));
const findings = models.flatMap((m) => {
  const wanted = wantedOf(m);
  const faces = facesUp(glbOf(m), minUp);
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
