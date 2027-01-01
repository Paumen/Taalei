import { writeFileSync } from 'node:fs';
import { readGlb, readAccessor, writeGlb, dot, sub, cross } from '../../catalog/tools/glb.mjs';
import { editablePrimitives, primitiveMatrix, repack, fixBounds } from '../edit/mesh-edit.mjs';
import { dropHidden, tidy } from './lib.mjs';

const HELP = `clean.mjs hidden <in.glb> <out.glb> [--wall <w>] [--dirs <n>]
clean.mjs cap <in.glb> <out.glb> [--drop-inner <d>] [--box x0,y0,z0,x1,y1,z1]
clean.mjs tidy <in.glb> <out.glb> <ref.glb>

hidden  Drops faces that cannot be seen from outside from any angle, so walls
  hidden inside a model (a gap between two halves, a buried layer, an inner
  shell) stop counting as thin. Each face is tested from 13 points on it in up to
  <n> (1024) directions. --wall limits the drop to faces whose own wall is under <w>.
cap     Closes the open holes of a model with fans of its own points, and removes
  triangles left doubled back to back. --drop-inner first removes faces that
  face into the model within <d> (the inside of a hollow straw or tube), so
  the closed part is solid. --box limits both to that region.
tidy    Puts the model back on the floor of <ref.glb> (the version before an edit)
  and recomputes the normals of every point that moved since <ref.glb>, so an
  edit by thicken or a point-moving script leaves no floating model and no stale
  shading.`;

function ray(o, d, [a, b, c]) {
  const e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), det = dot(e1, h);
  if (Math.abs(det) < 1e-14) return null;
  const s = sub(o, a), u = dot(s, h) / det;
  if (u < 0 || u > 1) return null;
  const q = cross(s, e1), v = dot(d, q) / det;
  if (v < 0 || u + v > 1) return null;
  return dot(e2, q) / det;
}

function cap(file, out, { inner = 0, box = null } = {}) {
  const glb = readGlb(file);
  const prim = editablePrimitives(glb.json)[0];
  const M = primitiveMatrix(glb.json, prim);
  const L = readAccessor(glb, prim.attributes.POSITION).data;
  const accessor = glb.json.accessors[prim.indices];
  const idx = readAccessor(glb, prim.indices).data;
  const P = [];
  for (let i = 0; i < L.length; i += 3) P.push([0, 1, 2].map((r) => M[r] * L[i] + M[4 + r] * L[i + 1] + M[8 + r] * L[i + 2] + M[12 + r]));
  const ids = new Map();
  const vid = P.map((p) => {
    const k = p.map((x) => Math.round(x * 1e4)).join(',');
    if (!ids.has(k)) ids.set(k, ids.size);
    return ids.get(k);
  });
  const inBox = (p) => !box || [0, 1, 2].every((k) => p[k] >= box[k] && p[k] <= box[k + 3]);
  let tris = [];
  for (let t = 0; t + 2 < idx.length; t += 3) tris.push([idx[t], idx[t + 1], idx[t + 2]]);

  let dropped = 0;
  if (inner) {
    const facesInward = (w) => {
      const p = w.map((i) => P[i]);
      const n = cross(sub(p[1], p[0]), sub(p[2], p[0]));
      const length = Math.hypot(...n);
      if (!length || !p.every(inBox)) return false;
      const dir = n.map((x) => x / length);
      const centre = [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3);
      return tris.some((b) => {
        if (b === w) return false;
        const r = ray(centre, dir, b.map((i) => P[i]));
        return r !== null && r > 1e-6 && r < inner;
      });
    };
    const keep = tris.filter((w) => !facesInward(w));
    dropped = tris.length - keep.length;
    tris = keep;
  }

  const edges = new Map();
  for (const w of tris) for (let k = 0; k < 3; k++) {
    const a = vid[w[k]], b = vid[w[(k + 1) % 3]];
    const e = a < b ? `${a},${b}` : `${b},${a}`;
    if (!edges.has(e)) edges.set(e, []);
    edges.get(e).push([w[k], w[(k + 1) % 3]]);
  }
  const open = new Map();
  for (const list of edges.values()) {
    if (list.length !== 1) continue;
    const [a, b] = list[0];
    if (inBox(P[a]) && inBox(P[b])) open.set(vid[a], [a, b]);
  }
  let caps = 0;
  const seen = new Set();
  for (const start of open.keys()) {
    if (seen.has(start)) continue;
    const loop = [];
    let v = start;
    for (let guard = 0; !seen.has(v) && guard < 1000; guard++) {
      seen.add(v);
      const e = open.get(v);
      if (!e) break;
      loop.push(e[0]);
      v = vid[e[1]];
    }
    if (loop.length < 3 || v !== start) continue;
    for (let i = 1; i + 1 < loop.length; i++) tris.push([loop[0], loop[i + 1], loop[i]]);
    caps++;
  }

  const copies = new Map();
  tris.forEach((w, i) => copies.set(w.map((k) => vid[k]).sort((a, b) => a - b).join(','), i));
  const last = new Set(copies.values());
  const doubles = tris.length - last.size;
  const flat = tris.filter((_, i) => last.has(i)).flat();
  const wide = accessor.componentType === 5125;
  if (!wide) accessor.componentType = 5123;
  accessor.count = flat.length;
  repack(glb, new Map([[prim.indices, Buffer.from(new (wide ? Uint32Array : Uint16Array)(flat).buffer)]]));
  fixBounds(glb);
  writeGlb(out, glb.json, glb.bin, writeFileSync);
  return { dropped, caps, doubles };
}

const [job, ...args] = process.argv.slice(2);
if (!['hidden', 'cap', 'tidy'].includes(job) || args.length < (job === 'tidy' ? 3 : 2) || args.includes('--help')) {
  console.log(HELP);
  process.exit(job === '--help' || args.includes('--help') ? 0 : 1);
}
const opt = (k) => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
const [file, out, ref] = args;
if (job === 'hidden') {
  const r = dropHidden(file, out, { wall: opt('--wall') === null ? null : Number(opt('--wall')), dirs: Number(opt('--dirs') ?? 1024) });
  console.log(`dropped ${r.dropped} of ${r.tris} faces`);
} else if (job === 'cap') {
  const r = cap(file, out, { inner: Number(opt('--drop-inner') ?? 0), box: opt('--box')?.split(',').map(Number) });
  console.log(`dropped ${r.dropped}, capped loops ${r.caps}, removed doubles ${r.doubles}`);
} else {
  const r = tidy(file, out, ref);
  console.log(`normals ${r.normals}, lifted ${(r.lift * 1000).toFixed(2)} mm`);
}
