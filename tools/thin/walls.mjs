import { readGlb, wallParts, dot, cross, norm } from '../../catalog/tools/glb.mjs';
import { writePng } from '../../catalog/tools/png.mjs';
import { editablePrimitives } from '../edit/mesh-edit.mjs';
import { loadMesh, faceWall, extentOf } from './lib.mjs';

const args = process.argv.slice(2);
if (!args.length || args.includes('--help')) {
  console.log(`walls.mjs <glb> [--under <wall>] [--json]
walls.mjs <glb> --draw <out.png> [--under <wall>]
Lists every part the G27 wall check measures, thinnest first: mesh, primitive,
triangles, the part's wall (what the lint uses), its thinnest sampled spot and
where that is, and the part's bounds. Parts the check skips say why.
--draw makes a picture instead: the model from the front, side, top and two
corners, with every face whose own wall is under --under (0.005) in red, so
the part G27 means is seen, not guessed.`);
  process.exit(0);
}
const opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };

const SIZE = 360;
const VIEWS = [[0, 0], [90, 0], [0, 89], [35, 25], [215, 25]];

function draw(file, out, limit) {
  const meshes = editablePrimitives(readGlb(file).json).map((_, at) => loadMesh(file, at));
  const tris = meshes.flatMap((mesh) => mesh.tris);
  const thin = meshes.flatMap((mesh) => {
    const far = extentOf(mesh).diag;
    return mesh.tris.map((t) => faceWall(mesh, t, far) < limit);
  });
  const width = SIZE * VIEWS.length;
  const pixels = new Uint8Array(width * SIZE * 4);
  for (let i = 0; i < width * SIZE; i++) pixels.set([245, 245, 242, 255], i * 4);
  VIEWS.forEach(([azimuth, elevation], view) => {
    const a = azimuth * Math.PI / 180, e = elevation * Math.PI / 180;
    const ahead = [Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)];
    const right = norm(cross([0, 1, 0], ahead)), up = cross(ahead, right);
    const flat = tris.map((t) => t.p.map((p) => [dot(p, right), dot(p, up), dot(p, ahead)]));
    const all = flat.flat();
    const low = [0, 1].map((k) => all.reduce((m, p) => Math.min(m, p[k]), Infinity));
    const high = [0, 1].map((k) => all.reduce((m, p) => Math.max(m, p[k]), -Infinity));
    const scale = SIZE / (Math.max(high[0] - low[0], high[1] - low[1]) * 1.08);
    const depth = new Float64Array(SIZE * SIZE).fill(-Infinity);
    flat.forEach((corners, n) => {
      const [p, q, r] = corners.map(([x, y, z]) => [(x - low[0]) * scale + SIZE * 0.04, SIZE * 0.96 - (y - low[1]) * scale, z]);
      const area = (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]);
      if (Math.abs(area) < 1e-9) return;
      const shade = 0.35 + 0.65 * Math.abs(dot(tris[n].n, ahead));
      const colour = (thin[n] ? [230, 40, 40] : [170, 170, 170]).map((c) => c * shade);
      const from = (k) => Math.max(0, Math.floor(Math.min(p[k], q[k], r[k])));
      const to = (k) => Math.min(SIZE - 1, Math.ceil(Math.max(p[k], q[k], r[k])));
      for (let y = from(1); y <= to(1); y++) for (let x = from(0); x <= to(0); x++) {
        const u = ((q[0] - x) * (r[1] - y) - (r[0] - x) * (q[1] - y)) / area;
        const v = ((r[0] - x) * (p[1] - y) - (p[0] - x) * (r[1] - y)) / area;
        const w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        const z = u * p[2] + v * q[2] + w * r[2];
        if (z <= depth[y * SIZE + x]) continue;
        depth[y * SIZE + x] = z;
        pixels.set(colour, (y * width + view * SIZE + x) * 4);
      }
    });
  });
  writePng(out, { width, height: SIZE, pixels });
  console.log(`${thin.filter(Boolean).length} of ${thin.length} faces under ${limit}`);
}

if (args.includes('--draw')) {
  draw(args[0], opt('--draw'), Number(opt('--under') ?? 0.005));
  process.exit(0);
}

const under = Number(opt('--under') ?? Infinity);
const parts = wallParts(readGlb(args[0])).sort((a, b) => (a.wall ?? 9) - (b.wall ?? 9)).filter((p) => p.wall === null ? under === Infinity : p.wall < under);
if (args.includes('--json')) { console.log(JSON.stringify(parts, null, 1)); process.exit(0); }
const f = (v) => (v === null || v === undefined ? '-' : v.toFixed(4));
const xyz = (q) => q.map((v) => v.toFixed(3)).join(',');
for (const p of parts) {
  const head = `${p.mesh} #${p.primitive}  tris ${p.tris}`.padEnd(34);
  console.log(p.wall === null
    ? `${head} skipped (${p.skipped})  box ${xyz(p.min)} .. ${xyz(p.max)}`
    : `${head} wall ${f(p.wall)}  thinnest ${f(p.thinnest)} at ${xyz(p.at)}  box ${xyz(p.min)} .. ${xyz(p.max)}`);
}
