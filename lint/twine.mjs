import { sub, cross, len } from '../catalog/tools/glb.mjs';
import { cellOf, glbOf, modelsOf, primitivesOf, read, report, VARS, wordsOrHelp } from './report.mjs';

const HELP = `twine.mjs [kit/model ...]

Checks style guide §5.4, rope: a model tagged with twine.tag has parts in the twine band, and its
rope stripes show. A triangle whose corners all sit on one spot of the band is
one flat tone, without stripes. Error when the model has no twine, or when more
than twine.maxFlat of its twine surface is flat. Read from the workfiles, sets
included. Settings are under twine in lint/variables.json.
Whether every rope part is in twine is not checked. Set the stripes with
node tools/edit/material/twine-uv.mjs.`;

const { tag, band, minSpan, maxFlat } = VARS.twine;
const { cols, rows } = VARS.golden.atlas;
const CELL = read(VARS.materials).bands[band];

const spanOf = (values) => Math.max(...values) - Math.min(...values);

function twineOf(glb) {
  let total = 0;
  let flat = 0;
  for (const { textured, uv, points, triangles } of primitivesOf(glb)) {
    if (!textured) continue;
    for (const corners of triangles) {
      if (cellOf(uv, corners) !== CELL) continue;
      const [a, b, c] = corners.map((i) => points[i]);
      const area = len(cross(sub(b, a), sub(c, a))) / 2;
      total += area;
      if (spanOf(corners.map((i) => uv[2 * i] * cols)) < minSpan && spanOf(corners.map((i) => uv[2 * i + 1] * rows)) < minSpan) flat += area;
    }
  }
  return { total, flat };
}

const models = modelsOf(wordsOrHelp(HELP)).filter((m) => m.tags.includes(tag));
const findings = models.flatMap((m) => {
  const { total, flat } = twineOf(glbOf(m));
  if (total && flat / total <= maxFlat) return [];
  const text = total ? `no stripes on ${Math.round((flat / total) * 100)}% of its ${band}` : `no ${band}`;
  return [{ level: 'error', id: m.id, kind: m.kind, text }];
});
report(findings, `${models.length} checked`);
