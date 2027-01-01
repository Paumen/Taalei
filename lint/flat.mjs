import { cellOf, glbOf, modelsOf, primitivesOf, read, report, VARS, wordsOrHelp } from './report.mjs';
import { idUnder } from './rules.mjs';

const HELP = `flat.mjs [kit/model ...]

Checks S6: a model does not read flat. Warns when every colour band on a model
is one flat tone, so no band runs light to dark over at least flat.minTone of
its height. One band with a gradient is enough to pass. Read from the workfiles.
Settings are under flat in lint/variables.json. Set a gradient with
node tools/edit/colour/v-profile.mjs.`;

const { minTone, exemptTags, exemptKinds } = VARS.flat;
const { rows } = VARS.golden.atlas;
const NAMES = new Map(Object.entries(read(VARS.materials).bands).map(([name, cell]) => [cell, name]));

function tonesOf(glb) {
  const tones = new Map();
  for (const { textured, uv, triangles } of primitivesOf(glb)) {
    if (!textured) continue;
    for (const corners of triangles) {
      const cell = cellOf(uv, corners);
      const { low, high } = tones.get(cell) ?? { low: Infinity, high: -Infinity };
      const v = corners.map((i) => uv[2 * i + 1] * rows);
      tones.set(cell, { low: Math.min(low, ...v), high: Math.max(high, ...v) });
    }
  }
  return tones;
}

const models = modelsOf(wordsOrHelp(HELP))
  .filter((m) => !m.tags.some((t) => exemptTags.includes(t)) && !exemptKinds.some((k) => idUnder(m.kind, k)));
const findings = models.flatMap((m) => {
  const tones = tonesOf(glbOf(m));
  if (!tones.size || [...tones.values()].some(({ low, high }) => high - low >= minTone)) return [];
  return [{ level: 'warning', id: m.id, kind: m.kind, text: `no gradient in ${[...tones.keys()].map((c) => NAMES.get(c) ?? c).join(' ')}` }];
});
report(findings, `${models.length} checked`);
