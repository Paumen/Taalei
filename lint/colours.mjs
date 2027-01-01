import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, readAccessor, worldMatrices } from '../catalog/tools/glb.mjs';
import { read, VARS, printTally, widthsOf } from './report.mjs';
import { buildPalettes, idUnder, materialIdsOf, paletteOf } from './rules.mjs';

const HELP = `colours.mjs [kit/model ...]

Checks that every colour on a model belongs to one of the materials it carries,
with the palettes lint/palette.mjs uses. Errors on each band no material allows
that covers at least colours.limit of the model's surface, except the bands a
special reason names. Read from the workfiles. Fix one with a missing material tag, tools/edit/colour/recolour.mjs, or a
palette.<material> on the kind in lint/kinds.json.
Settings are under colours in lint/variables.json; colours.extra adds bands to a
material for this check only.`;

const only = process.argv.slice(2);
if (only.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { limit, exemptTags, exemptKinds, extra } = VARS.colours;
const { cols, rows } = VARS.golden.atlas;
const MATERIALS = read(VARS.materials);
const NAMES = new Map(Object.entries(MATERIALS.bands).map(([name, cell]) => [cell, name]));
const PALETTES = buildPalettes(MATERIALS, read(VARS.kinds));
const materialIds = materialIdsOf(MATERIALS);

function sharesOf(glb) {
  const area = new Map();
  let total = 0;
  const world = worldMatrices(glb.json);
  for (const [n, node] of glb.json.nodes.entries()) for (const p of (world[n] && glb.json.meshes[node.mesh]?.primitives) || []) {
    const m = world[n];
    const raw = readAccessor(glb, p.attributes.POSITION).data;
    const pos = raw.map((_, i) => { const at = i - i % 3; return m[i % 3] * raw[at] + m[4 + i % 3] * raw[at + 1] + m[8 + i % 3] * raw[at + 2]; });
    const uv = p.attributes.TEXCOORD_0 === undefined ? null : readAccessor(glb, p.attributes.TEXCOORD_0).data;
    const index = p.indices === undefined ? Array.from({ length: pos.length / 3 }, (_, i) => i) : readAccessor(glb, p.indices).data;
    for (let t = 0; t + 2 < index.length; t += 3) {
      const corners = [index[t], index[t + 1], index[t + 2]];
      const [e, f] = [1, 2].map((c) => [0, 1, 2].map((k) => pos[3 * corners[c] + k] - pos[3 * corners[0] + k]));
      const size = Math.hypot(e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]) / 2;
      total += size;
      if (!uv) continue;
      const [u, v] = [0, 1].map((k) => corners.reduce((s, i) => s + uv[2 * i + k], 0) / 3);
      const cell = `${Math.floor(u * cols)},${Math.floor(v * rows)}`;
      area.set(cell, (area.get(cell) ?? 0) + size);
    }
  }
  return new Map([...area].map(([cell, size]) => [cell, size / total]));
}

const findings = [];
const failing = new Set();
let checked = 0;
for (const m of read(VARS.models).models) {
  const id = `${m.kit}/${m.name}`;
  if (only.length && !only.includes(id)) continue;
  const tags = m.tags ?? [];
  if (tags.some((t) => exemptTags.includes(t)) || exemptKinds.some((k) => idUnder(m.kind, k))) continue;
  checked++;
  const mats = tags.filter((t) => materialIds.has(t));
  const allowed = new Set(['transparent', ...mats.flatMap((t) => [...(paletteOf(t, m.size, m.kind, PALETTES)?.bands ?? []), ...(extra[t] ?? [])])]);
  const unexplained = (m.cells ?? []).filter((cell) => !m.specialBands?.includes(cell) && !allowed.has(NAMES.get(cell)));
  if (!unexplained.length) continue;
  const shares = sharesOf(readGlb(join(ROOT, VARS.golden.workfiles, m.kit, `${m.name}.glb`)));
  for (const cell of unexplained) {
    const share = shares.get(cell) ?? 0;
    if (share < limit) continue;
    failing.add(id);
    findings.push({ level: 'error', id, kit: m.kit, kind: m.kind, band: NAMES.get(cell) ?? cell, share, mats: mats.join(' ') || '—' });
  }
}

findings.sort((a, b) => a.id.localeCompare(b.id) || b.share - a.share);
const w = widthsOf(findings, ['id', 'kind', 'band']);
for (const f of findings) {
  console.log(`error  ${f.id.padEnd(w.id)}  ${f.kind.padEnd(w.kind)}  ${f.band.padEnd(w.band)}  ${String(Math.round(f.share * 100)).padStart(3)}%  has ${f.mats}`);
}
console.log('');
printTally(findings, 'kit');
console.log(`\n${checked} checked, ${failing.size} models with an unexplained colour, ${findings.length} errors`);
process.exitCode = findings.length ? 1 : 0;
