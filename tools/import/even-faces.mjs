import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor } from '../../catalog/tools/glb.mjs';

const HELP = `even-faces.mjs [--angle <deg>] [--band <band>] [--dry] <workfile.glb> [...]

Gives every flat face one shade. A flat face is a run of triangles that share
edges, lie in one plane (normals within --angle, default 2) and sit in one
cell of kits/colormap.png. Its corners all take the mean place in the cell, so
light and dark triangles side by side on one surface read as one. Faces whose
corners are shared with triangles outside the face are left alone, so curved,
smooth-shaded parts keep their shading. --band limits it to one band.
Needs no source model; face-bands.mjs is the one that reads the source.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BANDS = JSON.parse(readFileSync(resolve(ROOT, 'lint', 'materials.json'), 'utf8')).bands;

const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help')) {
  console.log(HELP);
  process.exit(argv.length ? 0 : 1);
}
const options = { angle: '2' };
const files = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--dry') options.dry = true;
  else if (argv[i].startsWith('--')) options[argv[i].slice(2)] = argv[++i];
  else files.push(argv[i]);
}
const only = options.band ? BANDS[options.band] : null;
if (options.band && !only) throw new Error(`no such band: ${options.band}`);
const minDot = Math.cos((Number(options.angle) * Math.PI) / 180);

for (const file of files) {
  const glb = readGlb(file);
  let faces = 0;
  let tris = 0;
  for (const mesh of glb.json.meshes) for (const prim of mesh.primitives) {
    if (prim.attributes.TEXCOORD_0 === undefined || prim.indices === undefined) continue;
    const P = readAccessor(glb, prim.attributes.POSITION).data;
    const I = readAccessor(glb, prim.indices).data;
    const acc = glb.json.accessors[prim.attributes.TEXCOORD_0];
    const view = glb.json.bufferViews[acc.bufferView];
    const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const step = view.byteStride ?? 8;
    const uv = (i) => new Float32Array(glb.bin.buffer, glb.bin.byteOffset + start + i * step, 2);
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
  console.log(`${file}: ${faces} faces evened, ${tris} triangles${options.dry ? ' (dry)' : ''}`);
}
