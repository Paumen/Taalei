import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor } from '../../../catalog/tools/glb.mjs';
import { editablePrimitives, primitiveMatrix, repack, welder } from '../mesh-edit.mjs';

const HELP = `kind-colours.mjs show <kit/model> [...]
kind-colours.mjs match [--dry] <kit/model> [...]

Compares the colours of a model with the catalogue models of its kind. A shade
runs from 0, the lightest end of a band, to 1, the darkest.

show   Per model: each band with its share of the surface and its mean shade,
  then the same for its peers. Flags OTHER BAND when no peer uses the band, and
  LIGHTER or DARKER when the shade is more than 0.12 off.
match  Moves each band to the shade of the peers, keeps the light and dark the
  model has inside it, and adds light at the top to dark at the bottom of each
  piece. Leaves glass, twine, glow and see-through parts as they are. It does
  not change bands: do that first with recolour.mjs.

Peers are the models of the deepest kind outside the model's own kit, since a
kit can share one fault. Where fewer than 3 of them use a band, the kind above
counts, then the one above that.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = (f) => JSON.parse(readFileSync(resolve(ROOT, f), 'utf8'));
const NAMES = Object.fromEntries(Object.entries(read('lint/materials.json').bands).filter(([, c]) => c).map(([k, c]) => [c, k]));
const KINDS = read('catalog/data/tags.json').tags.filter((t) => t.type === 'kind' && t.models);
const FIXED = new Set(['glass', 'twine']);
const OFF = 0.12;
const MIN_SHARE = 0.01;
const MIN_PEERS = 3;
const SLOPE = 0.34;
const SPREAD = 0.22;

export const fileOf = (id) => resolve(ROOT, 'kits', 'workfiles', `${id}.glb`);
export const kindOf = (id) => KINDS.filter((t) => t.models.includes(id)).map((t) => t.id).sort((a, b) => b.length - a.length)[0];

export function peersOf(id, kind) {
  const kit = `${id.split('/')[0]}/`;
  return [...new Set(KINDS.filter((t) => t.id === kind || t.id.startsWith(`${kind}-`)).flatMap((t) => t.models))].filter((m) => !m.startsWith(kit));
}

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const cellOf = (uv, i) => `${Math.floor(uv[2 * i] * 16)},${Math.floor(uv[2 * i + 1] * 4)}`;

function primitives(glb) {
  return editablePrimitives(glb.json).filter((p) => p.attributes.TEXCOORD_0 !== undefined
    && !['glow', 'glass'].includes(glb.json.materials?.[p.material]?.name)).map((prim) => {
    const pos = readAccessor(glb, prim.attributes.POSITION).data;
    const uvAccessor = glb.json.accessors[prim.attributes.TEXCOORD_0];
    const scale = uvAccessor.normalized ? { 5121: 255, 5123: 65535 }[uvAccessor.componentType] : 1;
    const uv = Float32Array.from(readAccessor(glb, prim.attributes.TEXCOORD_0).data, (x) => x / scale);
    const idx = readAccessor(glb, prim.indices).data;
    return { prim, pos, uv, idx };
  });
}

function totals(prims) {
  const bands = {};
  let all = 0;
  for (const { pos, uv, idx } of prims) {
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
      const u = [0, 1, 2].map((k) => pos[3 * b + k] - pos[3 * a + k]);
      const w = [0, 1, 2].map((k) => pos[3 * c + k] - pos[3 * a + k]);
      const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
      const name = NAMES[cellOf(uv, a)];
      if (!name) continue;
      const shade = [a, b, c].reduce((s, i) => s + ((uv[2 * i + 1] * 4) % 1), 0) / 3;
      const entry = (bands[name] ??= [0, 0]);
      entry[0] += area;
      entry[1] += area * shade;
      all += area;
    }
  }
  return Object.fromEntries(Object.entries(bands).map(([name, [area, sum]]) => [name, { share: area / all, shade: sum / area }])
    .filter(([, b]) => b.share > MIN_SHARE).sort((a, b) => b[1].share - a[1].share));
}

const seen = new Map();
function bandsOf(id) {
  if (!seen.has(id)) seen.set(id, totals(primitives(readGlb(fileOf(id)))));
  return seen.get(id);
}

export function compare(id) {
  const kind = kindOf(id);
  if (!kind) throw new Error(`${id} has no kind tag`);
  const levels = [];
  for (let k = kind; k; k = k.includes('-') ? k.slice(0, k.lastIndexOf('-')) : '') {
    levels.push({ kind: k, peers: peersOf(id, k) });
  }
  const own = levels[0].peers.map(bandsOf);
  const target = (band) => {
    for (const { peers } of levels) {
      const shades = peers.map((p) => bandsOf(p)[band]?.shade).filter((s) => s !== undefined);
      if (shades.length >= MIN_PEERS) return median(shades);
    }
    return null;
  };
  const bands = Object.entries(bandsOf(id)).map(([band, { share, shade }]) => {
    const used = own.filter((p) => p[band]).length;
    const want = FIXED.has(band) ? null : target(band);
    const flags = [];
    if (own.length && !used) flags.push('OTHER BAND');
    if (want !== null && Math.abs(shade - want) > OFF) flags.push(shade < want ? 'LIGHTER' : 'DARKER');
    return { band, share, shade, used, want, flags };
  });
  const common = {};
  for (const p of own) for (const [band, { share }] of Object.entries(p)) {
    (common[band] ??= { used: 0, share: 0 }).used++;
    common[band].share += share / own.length;
  }
  return { kind, peers: own.length, bands, common: Object.entries(common).sort((a, b) => b[1].share - a[1].share) };
}

export function describe(id) {
  const { kind, peers, bands, common } = compare(id);
  const pct = (x) => `${Math.round(x * 100)}%`;
  return [`${id}  ${kind}, ${peers} peers`,
    ...bands.map((b) => `  ${b.band.padEnd(11)} ${pct(b.share).padStart(4)}  shade ${b.shade.toFixed(2)}  peers ${b.want === null ? '   -' : b.want.toFixed(2)}, in ${b.used}/${peers}  ${b.flags.join(', ')}`.trimEnd()),
    `  peers use: ${common.slice(0, 7).map(([band, c]) => `${band} ${pct(c.share)} in ${c.used}`).join(', ')}`].join('\n');
}

function match(id, dry) {
  const glb = readGlb(fileOf(id));
  const wants = Object.fromEntries(compare(id).bands.filter((b) => b.want !== null).map((b) => [b.band, b]));
  const replaced = new Map();
  const prims = primitives(glb);
  const ys = prims.map(({ prim, pos }) => {
    const m = primitiveMatrix(glb.json, prim);
    return Float64Array.from({ length: pos.length / 3 }, (_, i) => m[1] * pos[3 * i] + m[5] * pos[3 * i + 1] + m[9] * pos[3 * i + 2] + m[13]);
  });
  const ends = (list) => list.reduce(([lo, hi], y) => [Math.min(lo, y), Math.max(hi, y)], [Infinity, -Infinity]);
  const [low, high] = ends(ys.flatMap((y) => [...y]));
  prims.forEach(({ prim, pos, uv, idx }, n) => {
    const y = ys[n];
    const { weld } = welder(pos);
    const point = Array.from(y, (_, i) => weld(i));
    const parent = [...point.keys()];
    const find = (a) => { while (parent[a] !== a) a = parent[a] = parent[parent[a]]; return a; };
    for (let t = 0; t < idx.length; t += 3) for (const k of [1, 2]) parent[find(point[idx[t]])] = find(point[idx[t + k]]);
    const span = new Map();
    point.forEach((p, i) => {
      const s = span.get(find(p)) ?? [Infinity, -Infinity];
      span.set(find(p), [Math.min(s[0], y[i]), Math.max(s[1], y[i])]);
    });
    for (let i = 0; i < y.length; i++) {
      const band = NAMES[cellOf(uv, i)];
      const to = wants[band];
      if (!to) continue;
      const [lo, hi] = span.get(find(point[i]));
      const row = Math.floor(uv[2 * i + 1] * 4);
      const slope = SLOPE * Math.min(1, (2 * (hi - lo)) / (high - low || 1));
      const own = Math.max(-SPREAD, Math.min(SPREAD, 0.8 * (uv[2 * i + 1] * 4 - row - to.shade)));
      const shade = to.want + own + slope * (0.5 - (hi - lo ? (y[i] - lo) / (hi - lo) : 0.5));
      uv[2 * i + 1] = (row + Math.max(0.04, Math.min(band === 'amber' ? 0.62 : 0.94, shade))) / 4;
    }
    const accessor = glb.json.accessors[prim.attributes.TEXCOORD_0];
    accessor.componentType = 5126;
    delete accessor.normalized;
    delete accessor.min;
    delete accessor.max;
    replaced.set(prim.attributes.TEXCOORD_0, Buffer.from(uv.buffer));
  });
  repack(glb, replaced);
  if (!dry) writeGlb(fileOf(id), glb.json, glb.bin, writeFileSync);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, ...rest] = process.argv.slice(2);
  const ids = rest.filter((a) => !a.startsWith('--'));
  if (!['show', 'match'].includes(mode) || !ids.length) {
    console.log(HELP);
    process.exit(process.argv.includes('--help') ? 0 : 1);
  }
  for (const id of ids) {
    if (mode === 'match') match(id, rest.includes('--dry'));
    else console.log(describe(id));
  }
  if (mode === 'match') console.log(`${ids.length} matched`);
}
