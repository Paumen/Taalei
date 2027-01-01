import { sub, cross, len } from '../catalog/tools/glb.mjs';
import { cellOf, glbOf, modelsOf, primitivesOf, read, report, VARS, wordsOrHelp } from './report.mjs';
import { buildPalettes, idUnder, materialIdsOf, paletteOf } from './rules.mjs';

const HELP = `colours.mjs [kit/model ...]

Checks that every colour on a model belongs to one of the materials it carries,
with the palettes the palette check of lint/catalog.mjs uses. Errors on each band no material allows
that covers at least colours.limit of the model's surface, except the bands a
special reason names. Read from the workfiles. Fix one with a missing material
tag, tools/edit/colour/recolour.mjs, or a palette.<material> on the kind in
lint/kinds.json.
Settings are under colours in lint/variables.json; colours.extra adds bands to a
material for this check only.`;

const { limit, exemptTags, exemptKinds, extra } = VARS.colours;
const MATERIALS = read(VARS.materials);
const NAMES = new Map(Object.entries(MATERIALS.bands).map(([name, cell]) => [cell, name]));
const PALETTES = buildPalettes(MATERIALS, read(VARS.kinds));
const materialIds = materialIdsOf(MATERIALS);

function sharesOf(glb) {
  const area = new Map();
  let total = 0;
  for (const { uv, points, triangles } of primitivesOf(glb)) {
    for (const corners of triangles) {
      const [a, b, c] = corners.map((i) => points[i]);
      const size = len(cross(sub(b, a), sub(c, a))) / 2;
      total += size;
      if (!uv) continue;
      const cell = cellOf(uv, corners);
      area.set(cell, (area.get(cell) ?? 0) + size);
    }
  }
  return new Map([...area].map(([cell, size]) => [cell, size / total]));
}

const models = modelsOf(wordsOrHelp(HELP))
  .filter((m) => !m.tags.some((t) => exemptTags.includes(t)) && !exemptKinds.some((k) => idUnder(m.kind, k)));
const findings = models.flatMap((m) => {
  const mats = m.tags.filter((t) => materialIds.has(t));
  const allowed = new Set(['transparent', ...mats.flatMap((t) => [...(paletteOf(t, m.size, m.kind, PALETTES)?.bands ?? []), ...(extra[t] ?? [])])]);
  const unexplained = (m.cells ?? []).filter((cell) => !m.specialBands?.includes(cell) && !allowed.has(NAMES.get(cell)));
  if (!unexplained.length) return [];
  const shares = sharesOf(glbOf(m));
  return unexplained.filter((cell) => (shares.get(cell) ?? 0) >= limit)
    .sort((a, b) => shares.get(b) - shares.get(a))
    .map((cell) => ({ level: 'error', id: m.id, kind: m.kind, text: `${NAMES.get(cell) ?? cell} on ${Math.round(shares.get(cell) * 100)}%, has ${mats.join(' ') || '—'}` }));
});
report(findings, `${models.length} checked`);
