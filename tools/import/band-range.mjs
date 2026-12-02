import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor } from '../../catalog/tools/glb.mjs';

const HELP = `band-range.mjs --band <band> --range <lo>,<hi> [--where <test,test>] [--dry] <workfile.glb> [...]

Pulls the triangles of one band into part of its cell: corners lighter than
--range lo move to lo, darker than hi move to hi, those between stay (0 the
lightest end of the cell, 1 the darkest). Use it where a band spans light and dark ends
on one part, so a few triangles sit far darker or lighter than their
neighbours: a light steel body with dark streaks, or a dark grip with pale
specks. --where keeps only triangles whose centre passes every test, as in
recolour.mjs: y>0.09,z<0.2. Corners shared with triangles left out stay put.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BANDS = JSON.parse(readFileSync(resolve(ROOT, 'lint', 'materials.json'), 'utf8')).bands;

const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help')) {
  console.log(HELP);
  process.exit(argv.length ? 0 : 1);
}
const options = {};
const files = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--dry') options.dry = true;
  else if (argv[i].startsWith('--')) options[argv[i].slice(2)] = argv[++i];
  else files.push(argv[i]);
}
const cell = BANDS[options.band];
if (!cell) throw new Error(`no such band: ${options.band}`);
const [col, row] = cell.split(',').map(Number);
const [lo, hi] = (options.range ?? '').split(',').map(Number);
if (!(lo >= 0 && hi <= 1 && lo < hi)) throw new Error('--range wants lo,hi between 0 and 1');
const tests = (options.where ?? '').split(',').filter(Boolean).map((t) => {
  const m = t.match(/^([xyz])([<>])(-?[\d.]+)$/);
  if (!m) throw new Error(`bad --where test: ${t}`);
  return { k: 'xyz'.indexOf(m[1]), gt: m[2] === '>', n: Number(m[3]) };
});

for (const file of files) {
  const glb = readGlb(file);
  let moved = 0;
  for (const mesh of glb.json.meshes) for (const prim of mesh.primitives) {
    if (prim.attributes.TEXCOORD_0 === undefined || prim.indices === undefined) continue;
    const P = readAccessor(glb, prim.attributes.POSITION).data;
    const I = readAccessor(glb, prim.indices).data;
    const acc = glb.json.accessors[prim.attributes.TEXCOORD_0];
    const view = glb.json.bufferViews[acc.bufferView];
    const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const step = view.byteStride ?? 8;
    const uv = (i) => new Float32Array(glb.bin.buffer, glb.bin.byteOffset + start + i * step, 2);
    const inCell = (i) => {
      const q = uv(i);
      return Math.floor(q[0] * 16) === col && Math.floor(q[1] * 4) === row;
    };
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
  console.log(`${file}: ${moved} vertices of ${options.band} into ${lo}-${hi}${options.dry ? ' (dry)' : ''}`);
}
