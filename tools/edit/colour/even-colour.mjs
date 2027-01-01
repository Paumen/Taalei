import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor } from '../../../catalog/tools/glb.mjs';

const HELP = `even-colour.mjs faces [--angle <deg>] [--band <band>] [--dry] <workfile.glb> [...]
even-colour.mjs range --band <band> --range <lo>,<hi> [--where <test,test>] [--dry] <workfile.glb> [...]
even-colour.mjs gradient --band <band> [--axis y] [--from 0.12] [--to 0.85] [--where <test,test>] [--dry] <workfile.glb> [...]

Evens out light and dark inside a band. Places in a cell of kits/colormap.png
run from 0, the lightest end, to 1, the darkest.

faces     Gives every flat face one shade. A flat face is a run of triangles that
  share edges, lie in one plane (normals within --angle, default 2) and sit in one
  cell. Its corners all take the mean place in the cell, so light and dark
  triangles side by side on one surface read as one. Faces whose corners are
  shared with triangles outside the face are left alone, so curved,
  smooth-shaded parts keep their shading. --band limits it to one band.
  Needs no source model; face-bands.mjs is the one that reads the source.
range     Pulls the triangles of one band into part of its cell: corners lighter
  than --range lo move to lo, darker than hi move to hi, those between stay. Use
  it where a few triangles sit far darker or lighter than their neighbours: a
  light steel body with dark streaks, or a dark grip with pale specks. --where
  keeps only triangles whose centre passes every test, as in recolour.mjs:
  y>0.09,z<0.2. Corners shared with triangles left out stay put.
gradient  Lays one even gradient over every vertex of a band: at the top of --axis
  (mesh space, y by default; -y, x, -x, z, -z also work) it takes --from of the
  cell, at the bottom --to. Use it where a part should read as one smooth surface
  but its corners sit at scattered places in the cell, or where two flat tones
  meet in a hard line. --where keeps only vertices whose position passes every test.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BANDS = JSON.parse(readFileSync(resolve(ROOT, 'lint', 'materials.json'), 'utf8')).bands;

const [job, ...argv] = process.argv.slice(2);
if (!['faces', 'range', 'gradient'].includes(job) || !argv.length || argv.includes('--help')) {
  console.log(HELP);
  process.exit(job && argv.includes('--help') || job === '--help' ? 0 : 1);
}
const options = { angle: '2', axis: 'y', from: '0.12', to: '0.85' };
const files = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--dry') options.dry = true;
  else if (argv[i].startsWith('--')) options[argv[i].slice(2)] = argv[++i];
  else files.push(argv[i]);
}
const only = options.band ? BANDS[options.band] : null;
if (!only && (options.band || job !== 'faces')) throw new Error(`no such band: ${options.band}`);
const [col, row] = (only ?? '').split(',').map(Number);
const dry = options.dry ? ' (dry)' : '';
const tests = (options.where ?? '').split(',').filter(Boolean).map((t) => {
  const m = t.match(/^([xyz])([<>])(-?[\d.]+)$/);
  if (!m) throw new Error(`bad --where test: ${t}`);
  return { k: 'xyz'.indexOf(m[1]), gt: m[2] === '>', n: Number(m[3]) };
});

const painted = (glb) => glb.json.meshes.flatMap((mesh) => mesh.primitives)
  .filter((prim) => prim.attributes.TEXCOORD_0 !== undefined && (job === 'gradient' || prim.indices !== undefined))
  .map((prim) => {
    const acc = glb.json.accessors[prim.attributes.TEXCOORD_0];
    const view = glb.json.bufferViews[acc.bufferView];
    const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const step = view.byteStride ?? 8;
    const uv = (i) => new Float32Array(glb.bin.buffer, glb.bin.byteOffset + start + i * step, 2);
    const inCell = (i) => {
      const q = uv(i);
      return Math.floor(q[0] * 16) === col && Math.floor(q[1] * 4) === row;
    };
    return {
      count: acc.count, uv, inCell,
      P: readAccessor(glb, prim.attributes.POSITION).data,
      I: prim.indices === undefined ? null : readAccessor(glb, prim.indices).data,
    };
  });

function faces(file) {
  const minDot = Math.cos((Number(options.angle) * Math.PI) / 180);
  const glb = readGlb(file);
  let faces = 0;
  let tris = 0;
  for (const { uv, P, I } of painted(glb)) {
    const T = I.length / 3;
    const normal = [];
    const offset = [];
    const cell = [];
    for (let t = 0; t < T; t++) {
      const v = [0, 1, 2].map((k) => [0, 1, 2].map((c) => P[I[t * 3 + k] * 3 + c]));
      const a = v[1].map((x, i) => x - v[0][i]);
      const b = v[2].map((x, i) => x - v[0][i]);
      const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const l = Math.hypot(...n) || 1;
      normal.push(n.map((x) => x / l));
      offset.push((n[0] * v[0][0] + n[1] * v[0][1] + n[2] * v[0][2]) / l);
      const cells = [0, 1, 2].map((k) => {
        const q = uv(I[t * 3 + k]);
        return `${Math.floor(q[0] * 16)},${Math.floor(q[1] * 4)}`;
      });
      cell.push(cells.every((c) => c === cells[0]) && (!only || cells[0] === only) ? cells[0] : null);
    }
    const key = (i) => [0, 1, 2].map((c) => Math.round(P[i * 3 + c] * 1e4)).join(',');
    const edges = new Map();
    for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) {
      const a = key(I[t * 3 + k]);
      const b = key(I[t * 3 + ((k + 1) % 3)]);
      const e = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (!edges.has(e)) edges.set(e, []);
      edges.get(e).push(t);
    }
    const parent = [...Array(T).keys()];
    const find = (x) => {
      while (parent[x] !== x) x = parent[x] = parent[parent[x]];
      return x;
    };
    for (const ts of edges.values()) for (let i = 1; i < ts.length; i++) {
      const a = ts[0];
      const b = ts[i];
      if (!cell[a] || cell[a] !== cell[b]) continue;
      const dot = normal[a][0] * normal[b][0] + normal[a][1] * normal[b][1] + normal[a][2] * normal[b][2];
      if (dot < minDot || Math.abs(offset[a] - offset[b]) > 1e-4) continue;
      parent[find(a)] = find(b);
    }
    const groups = new Map();
    for (let t = 0; t < T; t++) if (cell[t]) {
      const r = find(t);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r).push(t);
    }
    const users = new Map();
    for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) {
      const i = I[t * 3 + k];
      if (!users.has(i)) users.set(i, new Set());
      users.get(i).add(cell[t] ? find(t) : -1 - t);
    }
    for (const [root, ts] of groups) {
      if (ts.length < 2) continue;
      const vs = [...new Set(ts.flatMap((t) => [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]]))];
      if (vs.some((i) => users.get(i).size > 1 || !users.get(i).has(root))) continue;
      const values = vs.map((i) => uv(i)[1]);
      if (Math.max(...values) - Math.min(...values) < 0.004) continue;
      const mean = values.reduce((s, x) => s + x, 0) / values.length;
      if (!options.dry) for (const i of vs) uv(i)[1] = mean;
      faces++;
      tris += ts.length;
    }
  }
  if (!options.dry && faces) writeGlb(file, glb.json, glb.bin, writeFileSync);
  console.log(`${file}: ${faces} faces evened, ${tris} triangles${dry}`);
}

function range(file) {
  const [lo, hi] = (options.range ?? '').split(',').map(Number);
  if (!(lo >= 0 && hi <= 1 && lo < hi)) throw new Error('--range wants lo,hi between 0 and 1');
  const glb = readGlb(file);
  let moved = 0;
  for (const { uv, inCell, P, I } of painted(glb)) {
    const take = new Set();
    const keep = new Set();
    for (let t = 0; t < I.length; t += 3) {
      const vs = [I[t], I[t + 1], I[t + 2]];
      if (!vs.every(inCell)) continue;
      const c = [0, 1, 2].map((k) => vs.reduce((s, i) => s + P[i * 3 + k], 0) / 3);
      const pass = tests.every(({ k, gt, n }) => (gt ? c[k] > n : c[k] < n));
      for (const i of vs) (pass ? take : keep).add(i);
    }
    for (const i of take) {
      if (keep.has(i)) continue;
      const q = uv(i);
      const f = q[1] * 4 - row;
      const g = Math.min(hi, Math.max(lo, f));
      if (Math.abs(g - f) < 1e-4) continue;
      if (!options.dry) q[1] = (row + Math.min(0.995, g)) / 4;
      moved++;
    }
  }
  if (!options.dry && moved) writeGlb(file, glb.json, glb.bin, writeFileSync);
  console.log(`${file}: ${moved} vertices of ${options.band} into ${lo}-${hi}${dry}`);
}

function gradient(file) {
  const flip = options.axis.startsWith('-');
  const axis = ['x', 'y', 'z'].indexOf(options.axis.replace('-', ''));
  if (axis < 0) throw new Error(`no such axis: ${options.axis}`);
  const glb = readGlb(file);
  const hits = [];
  for (const { uv, inCell, P, count } of painted(glb)) {
    for (let i = 0; i < count; i++) {
      if (!inCell(i)) continue;
      if (!tests.every(({ k, gt, n }) => (gt ? P[i * 3 + k] > n : P[i * 3 + k] < n))) continue;
      hits.push([uv(i), P[i * 3 + axis] * (flip ? -1 : 1)]);
    }
  }
  if (!hits.length) {
    console.log(`${file}: no vertices in ${options.band}`);
    return;
  }
  const values = hits.map(([, h]) => h);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const from = Number(options.from);
  const to = Number(options.to);
  if (![from, to].every((v) => v >= 0 && v <= 1)) throw new Error('--from and --to want numbers between 0 and 1');
  for (const [q, h] of hits) {
    const t = (hi - h) / (hi - lo || 1);
    if (!options.dry) q[1] = (row + Math.min(0.995, from + t * (to - from))) / 4;
  }
  if (!options.dry) writeGlb(file, glb.json, glb.bin, writeFileSync);
  console.log(`${file}: ${hits.length} vertices in ${options.band}, ${from} at the top to ${to} at the bottom${dry}`);
}

for (const file of files) ({ faces, range, gradient })[job](file);
