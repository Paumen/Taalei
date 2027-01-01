import { glbOf, modelsOf, primitivesOf, read, report, VARS, wordsOrHelp } from './report.mjs';
import { idUnder } from './rules.mjs';

const HELP = `ceramic.mjs [kit/model ...]

Checks that ceramic pots are shaded by facing: light on top, dark below, within
ceramic.ranges of their band, off by no more than ceramic.tolerance. Read from
the workfiles. Settings are under ceramic in lint/variables.json. Set the shade
with node tools/edit/material/ceramic-shade.mjs.`;

const { kinds, ranges, tolerance } = VARS.ceramic;
const { cols, rows } = VARS.golden.atlas;
const MATERIALS = read(VARS.materials);

const bandOfTag = new Map();
(function walk(nodes) {
  for (const node of nodes) {
    if (node.id.startsWith('ceramic-')) bandOfTag.set(node.id, node.bands[0]);
    walk(node.children ?? []);
  }
})(MATERIALS.materials);

const bandsOf = (m) => m.tags.filter((t) => bandOfTag.has(t)).map((t) => bandOfTag.get(t));

function missesOf(glb, bands) {
  const cells = new Map(bands.map((band) => [MATERIALS.bands[band], band]));
  const off = {};
  for (const { world: w, uv, normal } of primitivesOf(glb)) {
    for (let i = 0; i < uv.length / 2; i++) {
      const col = Math.min(cols - 1, Math.floor(uv[2 * i] * cols)), row = Math.min(rows - 1, Math.floor(uv[2 * i + 1] * rows));
      const band = cells.get(`${col},${row}`);
      if (!band) continue;
      const n = [0, 1, 2].map((a) => w[a] * normal[3 * i] + w[a + 4] * normal[3 * i + 1] + w[a + 8] * normal[3 * i + 2]);
      const [top, bottom] = ranges[band];
      const want = top + (bottom - top) * (1 - n[1] / (Math.hypot(...n) || 1)) / 2;
      const miss = Math.abs(uv[2 * i + 1] * rows - row - want);
      if (miss > tolerance) off[band] = Math.max(off[band] ?? 0, miss);
    }
  }
  return Object.entries(off);
}

const models = modelsOf(wordsOrHelp(HELP)).filter((m) => kinds.some((k) => idUnder(m.kind, k)) && bandsOf(m).length);
const findings = models.flatMap((m) => missesOf(glbOf(m), bandsOf(m))
  .map(([band, miss]) => ({ level: 'error', id: m.id, kind: m.kind, text: `${band} off the facing shade by up to ${miss.toFixed(2)}` })));
report(findings, `${models.length} checked`);
