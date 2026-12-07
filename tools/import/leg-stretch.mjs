import { writeFileSync } from 'node:fs';
import { readGlb, writeGlb, readAccessor, worldMatrices } from '../../catalog/tools/glb.mjs';
import { repack, fixBounds } from './mesh-edit.mjs';

const HELP = `leg-stretch.mjs --cut <height> --by <metres> [--from <height>] <workfile.glb> [...]

Raises or lowers a seat or table top without resizing it. Everything at or
above --cut moves up by <metres> (down when negative); everything below is
stretched to fill the gap, normals follow. Take --cut just under the seat
board or table top. With --from, only the part between --from and --cut is
stretched and what lies below --from stays as it is: a foot, wheels, a base.
A small loose part that is round or oval seen from the front or the side (a
knob, a dial, a wheel, a handle bar, a row of knobs) moves as a whole and
keeps its shape; one that stands on the floor or on --from stays where it is.
A mesh node with a scale or turned off the vertical is refused, and mesh data
shared between nodes.`;

const ROUND_MAX = 0.12;
const ROUND_TOL = 0.2;
const ROUND_ASPECT = 1.7;
const ROW_GAP = 0.5;

export function legStretch(glb, cut, by, from = 0) {
  const { json } = glb;
  if (!(cut > from) || !(cut + by > from)) throw new Error('cut and cut + by must be above from');
  const k = (cut + by - from) / (cut - from);
  const world = worldMatrices(json);
  const nodes = json.nodes.map((node, i) => ({ node, m: world[i] })).filter((n) => n.node.mesh !== undefined && n.m);
  for (const { m } of nodes) {
    const cols = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]];
    if (cols.some((c) => Math.abs(Math.hypot(...c) - 1) > 1e-4)) throw new Error('mesh node with a scale');
    if (Math.abs(m[1]) > 1e-5 || Math.abs(m[9]) > 1e-5 || Math.abs(m[4]) > 1e-5 || Math.abs(m[6]) > 1e-5) throw new Error('mesh node turned off the vertical');
  }
  const prims = nodes.flatMap(({ node, m }) => json.meshes[node.mesh].primitives.map((p) => ({ p, m })));
  const map = (y) => (y >= cut ? y + by : y > from ? from + (y - from) * k : y);
  const parent = [];
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const join = (a, b) => { parent[find(a)] = find(b); };
  const seen = new Map();
  const verts = [];
  const starts = [];
  for (const { p, m } of prims) {
    if (starts.some((s) => s.pos === p.attributes.POSITION)) throw new Error('mesh data shared between nodes');
    const d = readAccessor(glb, p.attributes.POSITION).data;
    const start = verts.length;
    starts.push({ pos: p.attributes.POSITION, start });
    for (let i = 0; i < d.length; i += 3) {
      const w = [m[0] * d[i] + m[8] * d[i + 2] + m[12], m[5] * d[i + 1] + m[13], m[2] * d[i] + m[10] * d[i + 2] + m[14]];
      const id = verts.length;
      verts.push(w);
      parent.push(id);
      const key = w.map((v) => Math.round(v * 1e4)).join(',');
      if (seen.has(key)) join(id, seen.get(key)); else seen.set(key, id);
    }
    const idx = p.indices !== undefined ? readAccessor(glb, p.indices).data : Float64Array.from({ length: d.length / 3 }, (_, i) => i);
    for (let t = 0; t < idx.length; t += 3) { join(start + idx[t], start + idx[t + 1]); join(start + idx[t], start + idx[t + 2]); }
  }
  const parts = new Map();
  verts.forEach((w, i) => { const r = find(i); if (!parts.has(r)) parts.set(r, []); parts.get(r).push(w); });
  const box = (pts) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const w of pts) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], w[a]); hi[a] = Math.max(hi[a], w[a]); }
    return { lo, hi, c: lo.map((v, a) => (v + hi[a]) / 2), h: lo.map((v, a) => (hi[a] - v) / 2) };
  };
  const disc = (pts, a) => {
    const { c, h } = box(pts);
    if (h[a] < 1e-4 || Math.max(h[1], h[a]) > ROUND_ASPECT * Math.min(h[1], h[a])) return false;
    return pts.every((w) => Math.hypot((w[1] - c[1]) / h[1], (w[a] - c[a]) / h[a]) <= 1 + ROUND_TOL);
  };
  const row = (pts, a, height) => {
    const sorted = [...pts].sort((p, q) => p[a] - q[a]);
    const groups = [[sorted[0]]];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i][a] - sorted[i - 1][a] > ROW_GAP * height) groups.push([]);
      groups[groups.length - 1].push(sorted[i]);
    }
    return groups;
  };
  const shift = new Map();
  for (const [r, pts] of parts) {
    const { lo, hi, c, h } = box(pts);
    if (h[1] * 2 > ROUND_MAX || h[1] < 1e-4 || hi[1] <= from || lo[1] >= cut) continue;
    const round = [0, 2].some((a) => disc(pts, a) || row(pts, a, h[1] * 2).every((g) => g.length > 2 && disc(g, a)));
    if (round) shift.set(r, lo[1] <= from + 5e-3 ? 0 : map(c[1]) - c[1]);
  }
  const replaced = new Map();
  let at = 0;
  for (const { p, m } of prims) {
    const d = readAccessor(glb, p.attributes.POSITION).data;
    const out = new Float32Array(d);
    const below = new Uint8Array(d.length / 3);
    for (let i = 0; i < d.length; i += 3, at++) {
      const y = verts[at][1];
      const rigid = shift.get(find(at));
      below[i / 3] = rigid === undefined && y < cut && y > from ? 1 : 0;
      out[i + 1] = ((rigid === undefined ? map(y) : y + rigid) - m[13]) / m[5];
    }
    replaced.set(p.attributes.POSITION, Buffer.from(out.buffer));
    if (p.attributes.NORMAL === undefined) continue;
    const n = readAccessor(glb, p.attributes.NORMAL).data;
    const no = new Float32Array(n);
    for (let i = 0; i < n.length; i += 3) {
      if (!below[i / 3]) continue;
      const x = n[i], y = n[i + 1] / k, z = n[i + 2];
      const l = Math.hypot(x, y, z) || 1;
      no[i] = x / l; no[i + 1] = y / l; no[i + 2] = z / l;
    }
    replaced.set(p.attributes.NORMAL, Buffer.from(no.buffer));
  }
  glb.roundParts = shift.size;
  repack(glb, replaced);
  fixBounds(glb);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const take = (name) => {
    const at = args.indexOf(name);
    if (at < 0) return NaN;
    const v = Number(args[at + 1]);
    args.splice(at, 2);
    return v;
  };
  const cut = take('--cut'), by = take('--by'), from = take('--from') || 0;
  if (!args.length || Number.isNaN(cut) || Number.isNaN(by)) { console.log(HELP); process.exit(1); }
  for (const file of args) {
    const glb = readGlb(file);
    legStretch(glb, cut, by, from);
    writeGlb(file, glb.json, glb.bin, writeFileSync);
    console.log(`${file}: ${from}-${cut} -> ${from}-${(cut + by).toFixed(3)}, ${glb.roundParts} round parts kept`);
  }
}
