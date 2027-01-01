import { writeFileSync } from 'node:fs';
import { writeGlb, sub, dot } from '../../../catalog/tools/glb.mjs';
import { repack, fixBounds } from '../mesh-edit.mjs';
import { loadMesh, hits, tidy } from '../../thin/lib.mjs';

const HELP = `thinout.mjs <in.glb> <out.glb> [--wall <w>] [--over <w>] [--stem <d>] [--scale <n>] [--floor] [--dry]
Thins an upright vessel (cup, mug, glass, goblet). The outline stays: only the
inside of the cavity moves out, each point along its own wall, until the wall
is <w> (0.007) thick. Nothing moves when the median wall is not over --over
(0.008). Drink or other contents touching the wall follow it.
--stem <d> also narrows the stem, the narrowest solid stretch between foot and
bowl, to <d> across, easing into foot and bowl; knobs on it shrink along.
--scale multiplies every size above, for a scale-big model.
--floor also lowers the floor of the cavity, or the top of a plate or tray,
where the slab under it is thicker than <w>.
--dry measures only. Prints wall and stem before and after.`;

const args = process.argv.slice(2);
if (args.length < 2 || args.includes('--help')) { console.log(HELP); process.exit(0); }
const opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : Number(args[i + 1]); };
const [inFile, outFile] = args;
const scale = opt('--scale', 1);
const WALL = opt('--wall', 0.007) * scale, OVER = opt('--over', 0.008) * scale;
const FLOORS = args.includes('--floor');
const STEM = args.includes('--stem') ? opt('--stem') * scale : null;

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : null; };
const unit = (v) => { const l = Math.hypot(...v); return l > 0 ? v.map((x) => x / l) : [0, 0, 0]; };
const first = (list) => list.reduce((m, h) => (h[0] < m[0] ? h : m), [Infinity, null]);

function measure(mesh) {
  const { P } = mesh;
  const lo = [0, 1, 2].map((k) => Math.min(...P.map((p) => p[k])));
  const hi = [0, 1, 2].map((k) => Math.max(...P.map((p) => p[k])));
  const foot = P.filter((p) => p[1] < lo[1] + 0.03 * (hi[1] - lo[1]));
  const cx = (Math.min(...foot.map((p) => p[0])) + Math.max(...foot.map((p) => p[0]))) / 2;
  const cz = (Math.min(...foot.map((p) => p[2])) + Math.max(...foot.map((p) => p[2]))) / 2;
  const down = first(hits(mesh, [cx, hi[1] + 1, cz], [0, -1, 0]));
  const floor = down[1] ? hi[1] + 1 - down[0] : hi[1];
  const eye = [cx, floor + (FLOORS ? Math.max(0.6 * (hi[1] - floor), 0.02 * scale) : 0.6 * (hi[1] - floor)), cz];
  const radial = (p) => unit([p[0] - cx, 0, p[2] - cz]);

  const votes = new Map();
  for (let a = 0; a < 12; a++) {
    const d = [Math.cos(a * Math.PI / 6 + 0.2), 0, Math.sin(a * Math.PI / 6 + 0.2)];
    const t = first(hits(mesh, [cx + d[0], eye[1], cz + d[2]], d.map((x) => -x), 1))[1];
    if (t) votes.set(t.part, (votes.get(t.part) ?? 0) + 1);
  }
  const shell = [...votes].reduce((m, v) => (v[1] > m[1] ? v : m), [null, 0])[0] ?? down[1]?.part;
  const inner = new Set();
  for (const t of mesh.tris) {
    if (t.part !== shell || (FLOORS ? dot(t.n, sub(eye, t.c)) <= 0 : dot(t.n, radial(t.c)) > -0.15) || t.c[1] < floor - 1e-4) continue;
    const o = t.c.map((x, k) => x + t.n[k] * 1e-4);
    const to = sub(eye, o), far = Math.hypot(...to);
    if (hits(mesh, o, unit(to), far).length === 0) inner.add(t);
  }
  const points = new Map();
  for (const t of mesh.tris) {
    t.k.forEach((k, j) => {
      const q = points.get(k) ?? points.set(k, { p: t.p[j], n: [0, 0, 0], floor: false, inner: false }).get(k);
      if (inner.has(t)) { q.inner = true; for (let r = 0; r < 3; r++) q.n[r] += t.n[r] * t.area; } else if (!FLOORS && t.n[1] > 0.85) q.floor = true;
    });
  }
  const walls = [];
  for (const [k, q] of points) {
    if (!q.inner) continue;
    q.n = unit(q.n);
    const d = q.n.map((x) => -x);
    const flat = Math.hypot(d[0], d[2]);
    const through = (o, dir, side) => first(hits(mesh, o, dir, 0.2).filter(([, t]) => !t.k.includes(k) && dot(t.n, dir) > 0.2 && (!side || Math.abs(t.n[1]) < 0.85)))[0];
    let wall = Infinity;
    for (const tilt of [0, 0.5, -0.5]) {
      const c = Math.cos(tilt), s = Math.sin(tilt);
      const dir = flat > 1e-6 ? [d[0] * c - (d[0] / flat) * d[1] * s, d[1] * c + flat * s, d[2] * c - (d[2] / flat) * d[1] * s] : d;
      let at = through(q.p, dir, tilt !== 0);
      if (!Number.isFinite(at) && tilt === 0) at = through([q.p[0], q.p[1] - 0.002 * scale, q.p[2]], dir);
      if (tilt === 0) q.straight = Number.isFinite(at) ? at : null;
      wall = Math.min(wall, at * c);
    }
    q.wall = Number.isFinite(wall) ? wall : null;
    if (q.straight) walls.push(q.straight);
  }

  const levels = [];
  for (let l = 0; l < 48; l++) {
    const y = lo[1] + (floor - lo[1]) * (l + 0.5) / 48, r = [];
    for (let a = 0; a < 12; a++) {
      const d = [Math.cos(a * Math.PI / 6 + 0.2), 0, Math.sin(a * Math.PI / 6 + 0.2)];
      const h = first(hits(mesh, [cx + d[0], y, cz + d[2]], d.map((x) => -x), 1))[0];
      if (Number.isFinite(h)) r.push(1 - h);
    }
    if (r.length > 6) levels.push({ y, r: median(r) });
  }
  let stem = null;
  if (levels.length > 4) {
    const s = levels.reduce((m, v) => (v.r < m.r ? v : m));
    const below = Math.max(0, ...levels.filter((v) => v.y < s.y).map((v) => v.r));
    const above = levels[levels.length - 1].r;
    if (below > 1.5 * s.r && above > 1.5 * s.r) stem = { r: s.r, blend: 0.9 * Math.min(below, above) };
  }
  return { lo, hi, cx, cz, floor, radial, inner, points, wall: median(walls), stem };
}

const mesh = loadMesh(inFile);
const m = measure(mesh);
const moves = new Map();
const thinWalls = m.wall !== null && m.wall > OVER;
if (thinWalls) {
  const cap = FLOORS ? Infinity : 1.5 * (m.wall - WALL);
  for (const [k, q] of m.points) {
    if (!q.inner || q.wall === null || q.wall <= WALL || (FLOORS && q.wall > 4 * m.wall)) continue;
    const by = Math.min(q.wall - WALL, cap);
    moves.set(k, [-q.n[0] * by, q.floor ? 0 : -q.n[1] * by, -q.n[2] * by]);
  }
  const follow = [];
  for (const [k, q] of m.points) {
    if (q.inner || q.p[1] < m.floor - 0.002 * scale) continue;
    const out = m.radial(q.p);
    if (!out[0] && !out[2]) continue;
    const o = q.p.map((x, r) => x - out[r] * 0.0005);
    const [at, t] = first(hits(mesh, o, out, 0.0035 * scale).filter(([, f]) => m.inner.has(f)));
    if (!t) continue;
    const by = t.k.reduce((s, v) => { const d = moves.get(v) ?? [0, 0, 0]; return s + Math.hypot(d[0], d[2]) / 3; }, 0);
    if (by > 0) follow.push([k, q, [out[0] * by, 0, out[2] * by]]);
  }
  const partOf = new Map(), size = new Map(), near = new Map();
  for (const t of mesh.tris) for (const k of t.k) partOf.set(k, t.part);
  for (const [k, part] of partOf) size.set(part, (size.get(part) ?? 0) + 1);
  for (const [k] of follow) near.set(partOf.get(k), (near.get(partOf.get(k)) ?? 0) + 1);
  for (const [k, , d] of follow) if (near.get(partOf.get(k)) > 0.4 * size.get(partOf.get(k))) moves.set(k, d);
}
const thinStem = STEM !== null && m.stem && 2 * m.stem.r > STEM * 1.06 && m.stem.blend > m.stem.r * 1.15;
if (thinStem) {
  const { r: from, blend } = m.stem, to = STEM / 2;
  for (const [k, q] of m.points) {
    if (q.inner || q.p[1] >= m.floor - 1e-5) continue;
    const r = Math.hypot(q.p[0] - m.cx, q.p[2] - m.cz);
    if (r >= blend || r < 1e-6) continue;
    const next = r <= from ? r * to / from : to + (r - from) * (blend - to) / (blend - from);
    const out = m.radial(q.p), d = moves.get(k) ?? [0, 0, 0];
    moves.set(k, [d[0] + out[0] * (next - r), d[1], d[2] + out[2] * (next - r)]);
  }
}

const report = { wall: m.wall && +m.wall.toFixed(4), stem: m.stem && +(2 * m.stem.r).toFixed(4), thinWalls, thinStem: !!thinStem, moved: moves.size };
if (!args.includes('--dry') && moves.size) {
  const { glb, prim, M, P, vid } = mesh;
  const det = M[0] * (M[5] * M[10] - M[9] * M[6]) - M[4] * (M[1] * M[10] - M[9] * M[2]) + M[8] * (M[1] * M[6] - M[5] * M[2]);
  const inv = [
    [M[5] * M[10] - M[9] * M[6], M[8] * M[6] - M[4] * M[10], M[4] * M[9] - M[8] * M[5]],
    [M[9] * M[2] - M[1] * M[10], M[0] * M[10] - M[8] * M[2], M[8] * M[1] - M[0] * M[9]],
    [M[1] * M[6] - M[5] * M[2], M[4] * M[2] - M[0] * M[6], M[0] * M[5] - M[4] * M[1]],
  ].map((row) => row.map((x) => x / det));
  const bytes = Buffer.alloc(P.length * 12);
  P.forEach((p, i) => {
    const d = moves.get(vid[i]) ?? [0, 0, 0];
    const w = [p[0] + d[0] - M[12], p[1] + d[1] - M[13], p[2] + d[2] - M[14]];
    inv.forEach((row, k) => bytes.writeFloatLE(dot(row, w), i * 12 + k * 4));
  });
  repack(glb, new Map([[prim.attributes.POSITION, bytes]]));
  fixBounds(glb);
  writeGlb(outFile, glb.json, glb.bin, writeFileSync);
  tidy(outFile, outFile, inFile);
  const after = measure(loadMesh(outFile));
  report.wallAfter = after.wall && +after.wall.toFixed(4);
  report.stemAfter = after.stem && +(2 * after.stem.r).toFixed(4);
}
console.log(JSON.stringify(report));
