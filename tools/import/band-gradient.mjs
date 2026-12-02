import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor } from '../../catalog/tools/glb.mjs';

const HELP = `band-gradient.mjs --band <band> [--axis y] [--from 0.12] [--to 0.85] [--where <test,test>] [--dry] <workfile.glb> [...]

Lays one even gradient over every vertex of a band: at the top of --axis
(mesh space, y by default; -y, x, -x, z, -z also work) it takes --from of the
cell, at the bottom --to (0 the lightest end, 1 the darkest). Use it where a
part should read as one smooth surface but its corners sit at scattered places
in the cell, or where two flat tones meet in a hard line. --where keeps only
vertices whose position passes every test, as in recolour.mjs: y>0.1,x<0.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BANDS = JSON.parse(readFileSync(resolve(ROOT, 'lint', 'materials.json'), 'utf8')).bands;

const argv = process.argv.slice(2);
if (!argv.length || argv.includes('--help')) {
  console.log(HELP);
  process.exit(argv.length ? 0 : 1);
}
const options = { axis: 'y', from: '0.12', to: '0.85' };
const files = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--dry') options.dry = true;
  else if (argv[i].startsWith('--')) options[argv[i].slice(2)] = argv[++i];
  else files.push(argv[i]);
}
const cell = BANDS[options.band];
if (!cell) throw new Error(`no such band: ${options.band}`);
const [col, row] = cell.split(',').map(Number);
const flip = options.axis.startsWith('-');
const axis = 'xyz'.indexOf(options.axis.replace('-', ''));
if (axis < 0) throw new Error(`no such axis: ${options.axis}`);
const tests = (options.where ?? '').split(',').filter(Boolean).map((t) => {
  const m = t.match(/^([xyz])([<>])(-?[\d.]+)$/);
  if (!m) throw new Error(`bad --where test: ${t}`);
  return { k: 'xyz'.indexOf(m[1]), gt: m[2] === '>', n: Number(m[3]) };
});

for (const file of files) {
  const glb = readGlb(file);
  const hits = [];
  for (const mesh of glb.json.meshes) for (const prim of mesh.primitives) {
    if (prim.attributes.TEXCOORD_0 === undefined) continue;
    const P = readAccessor(glb, prim.attributes.POSITION).data;
    const acc = glb.json.accessors[prim.attributes.TEXCOORD_0];
    const view = glb.json.bufferViews[acc.bufferView];
    const start = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const step = view.byteStride ?? 8;
    for (let i = 0; i < acc.count; i++) {
      const q = new Float32Array(glb.bin.buffer, glb.bin.byteOffset + start + i * step, 2);
      if (Math.floor(q[0] * 16) !== col || Math.floor(q[1] * 4) !== row) continue;
      if (!tests.every(({ k, gt, n }) => (gt ? P[i * 3 + k] > n : P[i * 3 + k] < n))) continue;
      hits.push([q, P[i * 3 + axis] * (flip ? -1 : 1)]);
    }
  }
  if (!hits.length) {
    console.log(`${file}: no vertices in ${options.band}`);
    continue;
  }
  const values = hits.map(([, h]) => h);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const from = Number(options.from);
  const to = Number(options.to);
  for (const [q, h] of hits) {
    const t = (hi - h) / (hi - lo || 1);
    if (!options.dry) q[1] = (row + Math.min(0.995, from + t * (to - from))) / 4;
  }
  if (!options.dry) writeGlb(file, glb.json, glb.bin, writeFileSync);
  console.log(`${file}: ${hits.length} vertices in ${options.band}, ${from} at the top to ${to} at the bottom${options.dry ? ' (dry)' : ''}`);
}
