#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, readAccessor, worldMatrices } from '../../catalog/tools/glb.mjs';

const HELP = `mess.mjs [--top 48] [--json out.json] [--all] [--kind <prefix>] [ids]

Ranks catalogue models by how messy their mesh is, worst first. A rough guide
for the eye, not a rule. Reads catalog/build/catalog.json and the workfiles.

Signals, each a share from 0 to 1 of the model:
  tilt    surface that is ${'0.5'}-6 degrees off level, upright or square
  skew    outline and crease edges that are 0.5-6 degrees off an axis
  wobble  neighbouring triangles that are 0.5-6 degrees off flat to each other
  needle  long thin triangles that are not half of a rectangle
  tiny    triangles under 1% of the model's size
  bits    loose pieces under 3% of the model's size, as a share of all pieces
  sym     points that miss their mirror twin by 0.1-1% of the model's size,
          on a model that is otherwise mirror-equal

Each signal becomes a rank among the scored models (0-100); the score is the
mean of a model's three highest ranks. Without --all, env-* and char-* kinds
are left out: rocks, plants and bodies are uneven on purpose.`;

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const VALUE_FLAGS = ['top', 'json', 'kind'];
const flag = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
if (args.includes('--help')) { console.log(HELP); process.exit(0); }
const ids = args.filter((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1]?.slice(2)));
const top = Number(flag('top', '48'));
const kindPrefix = flag('kind');
const all = args.includes('--all');

const LOW = 0.5, HIGH = 6, CREASE = 20;
const SIGNALS = ['tilt', 'skew', 'wobble', 'needle', 'tiny', 'bits', 'sym'];
const DEG = 180 / Math.PI;
const offAxis = (x, y, z) => Math.acos(Math.min(1, Math.max(Math.abs(x), Math.abs(y), Math.abs(z)))) * DEG;
const slight = (deg) => deg > LOW && deg < HIGH;

function worldTriangles(glb) {
  const { json } = glb;
  const world = worldMatrices(json);
  const positions = [], indices = [];
  json.nodes?.forEach((node, n) => {
    if (node.mesh === undefined || !world[n]) return;
    const m = world[n];
    for (const prim of json.meshes[node.mesh].primitives) {
      if ((prim.mode ?? 4) !== 4 || prim.attributes.POSITION === undefined) continue;
      const pos = readAccessor(glb, prim.attributes.POSITION).data;
      const base = positions.length / 3;
      for (let i = 0; i < pos.length; i += 3) {
        const x = pos[i], y = pos[i + 1], z = pos[i + 2];
        positions.push(m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]);
      }
      if (prim.indices === undefined) for (let i = 0; i < pos.length / 3; i++) indices.push(base + i);
      else for (const i of readAccessor(glb, prim.indices).data) indices.push(base + i);
    }
  });
  return { positions, indices };
}

function mirrorMiss(points, count, min, max, diag) {
  const tight = diag * 0.001, loose = diag * 0.01;
  const cell = (v, k) => Math.floor((v - min[k]) / loose);
  const grid = new Map();
  const key = (a, b, c) => (a + 2) * 1e8 + (b + 2) * 1e4 + (c + 2);
  for (let p = 0; p < count; p++) {
    const k = key(cell(points[3 * p], 0), cell(points[3 * p + 1], 1), cell(points[3 * p + 2], 2));
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  let worst = 0;
  for (const axis of [0, 2]) {
    const centre = (min[axis] + max[axis]) / 2;
    let near = 0, matched = 0;
    for (let p = 0; p < count; p++) {
      const q = [points[3 * p], points[3 * p + 1], points[3 * p + 2]];
      q[axis] = 2 * centre - q[axis];
      const c = [cell(q[0], 0), cell(q[1], 1), cell(q[2], 2)];
      let best = Infinity;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        for (const o of grid.get(key(c[0] + dx, c[1] + dy, c[2] + dz)) ?? []) {
          best = Math.min(best, Math.hypot(points[3 * o] - q[0], points[3 * o + 1] - q[1], points[3 * o + 2] - q[2]));
        }
      }
      if (best < loose) { matched++; if (best >= tight) near++; }
    }
    if (matched >= 0.9 * count) worst = Math.max(worst, near / count);
  }
  return worst;
}

function measure(glb) {
  const { positions, indices } = worldTriangles(glb);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) { min[i % 3] = Math.min(min[i % 3], positions[i]); max[i % 3] = Math.max(max[i % 3], positions[i]); }
  const diag = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  if (!(diag > 0)) return null;

  const eps = diag * 1e-5;
  const weld = new Int32Array(positions.length / 3), seen = new Map(), points = [];
  for (let v = 0; v < weld.length; v++) {
    const k = `${Math.round(positions[3 * v] / eps)},${Math.round(positions[3 * v + 1] / eps)},${Math.round(positions[3 * v + 2] / eps)}`;
    if (!seen.has(k)) { seen.set(k, seen.size); points.push(positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]); }
    weld[v] = seen.get(k);
  }
  const count = seen.size;

  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const edges = new Map();
  const normals = [];
  let area = 0, tiltArea = 0, tris = 0, needles = 0, tiny = 0;

  for (let t = 0; t < indices.length; t += 3) {
    const v = [weld[indices[t]], weld[indices[t + 1]], weld[indices[t + 2]]];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    const p = v.map((i) => [points[3 * i], points[3 * i + 1], points[3 * i + 2]]);
    const e = [0, 1, 2].map((i) => [0, 1, 2].map((k) => p[(i + 1) % 3][k] - p[i][k]));
    const n = [e[0][1] * e[1][2] - e[0][2] * e[1][1], e[0][2] * e[1][0] - e[0][0] * e[1][2], e[0][0] * e[1][1] - e[0][1] * e[1][0]];
    const twice = Math.hypot(...n);
    const lengths = e.map((x) => Math.hypot(...x));
    const longest = Math.max(...lengths);
    if (!(twice > longest * longest * 1e-6)) continue;
    const index = normals.length / 3;
    normals.push(n[0] / twice, n[1] / twice, n[2] / twice);
    tris++;
    area += twice / 2;
    if (slight(offAxis(n[0] / twice, n[1] / twice, n[2] / twice))) tiltArea += twice / 2;
    const angles = [0, 1, 2].map((i) => Math.asin(Math.min(1, twice / (lengths[i] * lengths[(i + 2) % 3]))) * DEG);
    const obtuse = [0, 1, 2].some((i) => e[i][0] * e[(i + 2) % 3][0] + e[i][1] * e[(i + 2) % 3][1] + e[i][2] * e[(i + 2) % 3][2] > 0);
    const smallest = Math.min(...angles);
    const square = !obtuse && angles.some((a) => a > 80);
    if (smallest < 5 && !square) needles++;
    if (longest < diag * 0.01) tiny++;
    for (let i = 0; i < 3; i++) {
      const a = v[i], b = v[(i + 1) % 3];
      parent[find(a)] = find(b);
      const k = Math.min(a, b) * count + Math.max(a, b);
      const entry = edges.get(k);
      if (entry) entry.push(index); else edges.set(k, [index]);
    }
  }
  if (!tris) return null;

  let inner = 0, wobble = 0, outline = 0, skew = 0;
  for (const [k, faces] of edges) {
    const a = Math.floor(k / count), b = k % count;
    const d = [points[3 * b] - points[3 * a], points[3 * b + 1] - points[3 * a + 1], points[3 * b + 2] - points[3 * a + 2]];
    const length = Math.hypot(...d);
    let fold = 180;
    if (faces.length === 2) {
      const [f, g] = faces;
      fold = Math.acos(Math.max(-1, Math.min(1, normals[3 * f] * normals[3 * g] + normals[3 * f + 1] * normals[3 * g + 1] + normals[3 * f + 2] * normals[3 * g + 2]))) * DEG;
      inner += length;
      if (slight(fold)) wobble += length;
    }
    if (faces.length !== 2 || fold > CREASE) {
      outline += length;
      if (slight(offAxis(d[0] / length, d[1] / length, d[2] / length))) skew += length;
    }
  }

  const boxes = new Map();
  for (let p = 0; p < count; p++) {
    const r = find(p);
    let box = boxes.get(r);
    if (!box) boxes.set(r, box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (let k = 0; k < 3; k++) { box[k] = Math.min(box[k], points[3 * p + k]); box[3 + k] = Math.max(box[3 + k], points[3 * p + k]); }
  }
  let small = 0;
  for (const box of boxes.values()) if (Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) < diag * 0.03) small++;

  return {
    tilt: tiltArea / area,
    skew: outline ? skew / outline : 0,
    wobble: inner ? wobble / inner : 0,
    needle: needles / tris,
    tiny: tiny / tris,
    bits: boxes.size > 1 ? small / boxes.size : 0,
    sym: mirrorMiss(points, count, min, max, diag),
  };
}

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog', 'build', 'catalog.json'), 'utf8'));
const idOf = (m) => `${m.kit}/${m.name}`;
const models = catalog.models.filter((m) => {
  if (ids.length) return ids.includes(idOf(m));
  if (kindPrefix) return m.kind.startsWith(kindPrefix);
  return all || !/^(env|char)(-|$)/.test(m.kind);
});

const rows = [];
for (const m of models) {
  const values = measure(readGlb(path.join(ROOT, 'kits', 'workfiles', m.kit, `${m.name}.glb`)));
  if (values) rows.push({ id: idOf(m), kind: m.kind, tris: m.tris, ...values });
}

for (const s of SIGNALS) {
  const sorted = rows.map((r) => r[s]).sort((a, b) => a - b);
  const below = (v) => { let lo = 0, hi = sorted.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; } return lo; };
  for (const r of rows) (r.rank ??= {})[s] = Math.round(100 * below(r[s]) / sorted.length);
}
for (const r of rows) {
  const best = Object.values(r.rank).sort((a, b) => b - a).slice(0, 3);
  r.score = Math.round(best.reduce((a, b) => a + b, 0) / 3);
  r.why = SIGNALS.filter((s) => r.rank[s] >= 90).sort((a, b) => r.rank[b] - r.rank[a]);
}
rows.sort((a, b) => b.score - a.score || SIGNALS.reduce((n, s) => n + b.rank[s] - a.rank[s], 0));

const pct = (v) => `${(100 * v).toFixed(v < 0.1 ? 1 : 0)}%`.padStart(6);
console.log(`${'score'.padEnd(6)}${SIGNALS.map((s) => s.padStart(7)).join('')}  model`);
for (const r of rows.slice(0, top)) console.log(`${String(r.score).padEnd(6)}${SIGNALS.map((s) => ` ${pct(r[s])}`).join('')}  ${r.id}  (${r.kind})`);
console.log(`${rows.length} models scored`);

const jsonOut = flag('json');
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(rows.map((r) => ({ ...r, ...Object.fromEntries(SIGNALS.map((s) => [s, +r[s].toFixed(4)])) })), null, 1));
