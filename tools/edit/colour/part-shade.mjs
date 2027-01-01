#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { readGlb, readAccessor, writeGlb } from '../../../catalog/tools/glb.mjs';

const HELP = `part-shade.mjs [--out <dir>] [--trunk <bands> [--foliage <bands>]] [--stem <band>] [--dry] <file.glb> [...]

Gives every part the light-to-dark gradient of the Grab3D models in the
catalogue. A part is a run of triangles of one band joined on shared positions.
Every vertex keeps its cell of kits/colormap.png and its u; its v becomes
  base + run * depth (0 at the top of its part, 1 at its bottom) - 0.11 * normal y
with base 0.05 and run 0.53, for ivory 0.03 and 0.31, for slate and basalt 0.15
and 0.40. Glass and twine are left as they are; glass-uv.mjs sets the glass.

Tones the source gives to single stones, planks, grooves or craters stay: the
part of the old v that facing (0.23 * normal y) does not explain, counted from
the lightest tone of that band in the model, is added on top. A small part of
another tone inside a bigger part of its band, such as a crater or a painted
line, takes the depth of that bigger part, so it keeps standing out.

--trunk shades a tree by style guide §5.5: the named bands run from 0.80 where the
foliage starts to 0.20 at the base, and the --foliage bands from 0.08 to 0.85
per part. --stem does mushroom stems: parts of that band over a quarter of
the model's height run from 0.80 under the cap to 0.20 at the base.`;

const FACING = 0.11;
const SOURCE_FACING = 0.23;
const RUNS = { ivory: [0.03, 0.31], slate: [0.15, 0.4], basalt: [0.15, 0.4] };
const DEFAULT_RUN = [0.05, 0.53];
const FOLIAGE_RUN = [0.08, 0.77];
const TRUNK_RUN = [0.8, -0.6];
const SKIP = new Set(['glass', 'twine']);

const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(name);
  return at < 0 ? null : args.splice(at, 2)[1];
};
const flag = (name) => {
  const at = args.indexOf(name);
  return at >= 0 && args.splice(at, 1).length > 0;
};
if (!args.length || flag('--help')) {
  console.log(HELP);
  process.exit(0);
}
const out = option('--out');
const trunk = new Set(option('--trunk')?.split(',') ?? []);
const foliage = new Set(option('--foliage')?.split(',') ?? []);
const stem = option('--stem');
const dry = flag('--dry');

const bands = JSON.parse(readFileSync(new URL('../../../lint/materials.json', import.meta.url), 'utf8')).bands;
const bandOf = Object.fromEntries(Object.entries(bands).filter(([, cell]) => cell).map(([name, cell]) => [cell, name]));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function load(glb) {
  const vertices = [];
  const triangles = [];
  for (const mesh of glb.json.meshes) {
    for (const primitive of mesh.primitives) {
      const { POSITION, NORMAL, TEXCOORD_0 } = primitive.attributes;
      if (TEXCOORD_0 === undefined) continue;
      const position = readAccessor(glb, POSITION).data;
      const normal = readAccessor(glb, NORMAL).data;
      const uv = readAccessor(glb, TEXCOORD_0).data;
      const first = vertices.length;
      const accessor = glb.json.accessors[TEXCOORD_0];
      const view = glb.json.bufferViews[accessor.bufferView];
      const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
      for (let i = 0; i < uv.length / 2; i++) {
        const row = Math.min(3, Math.floor(uv[i * 2 + 1] * 4));
        vertices.push({
          p: position.slice(i * 3, i * 3 + 3),
          up: normal[i * 3 + 1],
          band: bandOf[`${Math.floor(uv[i * 2] * 16)},${row}`],
          row,
          v: uv[i * 2 + 1] * 4 - row,
          at: start + i * (view.byteStride ?? 8) + 4,
          area: 0,
        });
      }
      const index = readAccessor(glb, primitive.indices).data;
      for (let i = 0; i < index.length; i += 3) triangles.push([0, 1, 2].map((k) => first + index[i + k]));
    }
  }
  for (const t of triangles) {
    const [a, b, c] = t.map((i) => vertices[i].p);
    const u = b.map((x, k) => x - a[k]);
    const w = c.map((x, k) => x - a[k]);
    const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 6;
    for (const i of t) vertices[i].area += area;
  }
  return { vertices, triangles };
}

function parts({ vertices, triangles }) {
  const parent = vertices.map((_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const seen = new Map();
  vertices.forEach((vertex, i) => {
    const key = `${vertex.band}|${Array.from(vertex.p, (x) => x.toFixed(4)).join()}`;
    if (seen.has(key)) parent[find(i)] = find(seen.get(key));
    else seen.set(key, i);
  });
  for (const [a, b, c] of triangles) {
    parent[find(b)] = find(a);
    parent[find(c)] = find(a);
  }
  const groups = new Map();
  vertices.forEach((vertex, i) => {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(vertex);
  });
  return [...groups.values()];
}

function lightestTone(vertices) {
  const rest = vertices.filter((x) => Math.abs(x.up) < 0.6);
  const list = (rest.length > 2 ? rest : vertices)
    .map((x) => [x.v + SOURCE_FACING * x.up, x.area])
    .sort((a, b) => a[0] - b[0]);
  const total = list.reduce((sum, x) => sum + x[1], 0);
  let sum = 0;
  for (const [tone, area] of list) if ((sum += area) >= total * 0.05) return tone;
  return list.at(-1)[0];
}

const extent = (group) => {
  let low = Infinity;
  let high = -Infinity;
  for (const { p } of group) {
    low = Math.min(low, p[1]);
    high = Math.max(high, p[1]);
  }
  return [low, high];
};

const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

function box(group) {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (const { p } of group) {
    for (let k = 0; k < 3; k++) {
      low[k] = Math.min(low[k], p[k]);
      high[k] = Math.max(high[k], p[k]);
    }
  }
  return { low, high };
}

function hostOf(part, all) {
  const size = (x) => Math.hypot(...x.box.high.map((h, k) => h - x.box.low[k]));
  const tall = (x) => x.box.high[1] - x.box.low[1];
  const slack = 0.02 * size(part);
  return all
    .filter((x) => x !== part && x.band === part.band && Math.abs(x.tone - part.tone) > 0.1)
    .filter((x) => size(part) < 0.5 * size(x) && tall(part) < 0.6 * tall(x))
    .filter((x) => [0, 1, 2].every((k) => part.box.low[k] >= x.box.low[k] - slack && part.box.high[k] <= x.box.high[k] + slack))
    .sort((a, b) => size(a) - size(b))[0];
}

const depthOver = ([low, high]) => (vertex) =>
  high - low > 1e-4 ? clamp((high - vertex.p[1]) / (high - low), 0, 1) : vertex.up < -0.5 ? 1 : 0;

function trunkExtent(vertices, groups) {
  const [low, high] = extent(vertices.filter((x) => trunk.has(x.band)));
  const starts = groups
    .filter((group) => foliage.has(group[0].band))
    .map((group) => extent(group)[0])
    .filter((y) => y > low + 0.2 * (high - low));
  return [low, Math.min(high, ...starts)];
}

for (const file of args) {
  const glb = readGlb(file);
  const model = load(glb);
  const groups = parts(model);
  const tone = {};
  for (const band of new Set(model.vertices.map((x) => x.band))) {
    tone[band] = lightestTone(model.vertices.filter((x) => x.band === band));
  }
  const ownTone = ({ v, up, band }) => (v < 0.045 && up > 0 ? 0 : Math.max(0, v + SOURCE_FACING * up - tone[band] - 0.03));
  const facts = groups.map((part) => ({ part, band: part[0].band, box: box(part), tone: middle(part.map(ownTone)) }));
  const hosts = new Map(facts.map((x) => [x.part, hostOf(x, facts)?.part]));
  const modelExtent = extent(model.vertices);
  for (const part of groups) {
    const band = part[0].band;
    if (!band || SKIP.has(band)) continue;
    let range = extent(hosts.get(part) ?? part);
    let [base, run] = RUNS[band] ?? DEFAULT_RUN;
    if (foliage.has(band)) [base, run] = FOLIAGE_RUN;
    if (trunk.has(band)) {
      range = trunkExtent(model.vertices, groups);
      [base, run] = TRUNK_RUN;
    }
    if (band === stem && range[1] - range[0] > 0.25 * (modelExtent[1] - modelExtent[0])) [base, run] = TRUNK_RUN;
    const depth = depthOver(range);
    for (const vertex of part) {
      const own = ownTone(vertex);
      const v = base + 0.8 * own + run * (depth(vertex) + 0.6 * own * (0.5 - depth(vertex))) - FACING * vertex.up;
      glb.bin.writeFloatLE((vertex.row + clamp(v, 0.03, 0.95)) / 4, vertex.at);
    }
  }
  if (dry) continue;
  glb.json.asset.generator = 'taalei';
  writeGlb(out ? `${out}/${basename(file)}` : file, glb.json, glb.bin, writeFileSync);
}
console.log(`${dry ? 'checked' : 'shaded'} ${args.length} models`);
