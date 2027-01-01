import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readGlb, writeGlb, readAccessor, worldMatrices } from '../../../catalog/tools/glb.mjs';
import { repack, fixBounds } from '../mesh-edit.mjs';

const HELP = `resize.mjs scale [--to <scale> | --by <factor>] <workfile.glb | dir> [...]
resize.mjs stretch [--x <factor>] [--y <factor>] [--z <factor>] <workfile.glb | dir> [...]
resize.mjs legs --cut <height> --by <metres> [--from <height>] <workfile.glb | dir> [...]

scale    Resizes the whole model. A workfile carries its size in its geometry: no
  scene root node has a scale. Without --to or --by, a root's scale is built into
  the geometry below it and dropped. With --to, the model is resized from the
  scale its taaleiland extras record to <scale>, about its root origin, and the
  record is set to <scale>. --by multiplies each model's recorded scale, keeping
  per-model factors apart.
stretch  Stretches along single axes. --y works about the ground plane: every
  vertex, node and animated translation height is multiplied by <factor>,
  normals follow. --x and --z work about the centre of the model's footprint on
  its vertices only. A node turned so that its height leans into another axis
  is refused, and for --x and --z also a mesh node with a scale or mesh data
  shared between nodes. Use scale --by first for the size in every direction.
  Building parts of a grid kit (lint/grid.json): scale --by <width factor>,
  then stretch --y <height factor / width factor>.
legs     Raises or lowers a seat or table top without resizing it. Everything at
  or above --cut moves up by <metres> (down when negative); everything below is
  stretched to fill the gap, normals follow. Take --cut just under the seat
  board or table top. With --from, only the part between --from and --cut is
  stretched and what lies below --from stays as it is: a foot, wheels, a base.
  A small loose part that is round or oval seen from the front or the side (a
  knob, a dial, a wheel, a handle bar, a row of knobs) moves as a whole and
  keeps its shape; one that stands on the floor or on --from stays where it is.
  A mesh node with a scale or turned off the vertical is refused, and mesh data
  shared between nodes.

stretch and legs refuse a model with a skeleton.`;

const label = (json) => json.extras?.taaleiland ?? json.asset?.extras?.taaleiland;

function subtree(json, root) {
  const out = [];
  const walk = (i) => { out.push(i); for (const c of json.nodes[i].children ?? []) walk(c); };
  walk(root);
  return out;
}

function scaleGlb(glb, to, by) {
  const { json } = glb;
  const roots = json.scenes[json.scene ?? 0].nodes;
  const record = label(json);
  let r = 1;
  if (by !== undefined) to = record?.schaal * by;
  if (to !== undefined) {
    if (typeof record?.schaal !== 'number' || record.schaal <= 0) throw new Error('no scale recorded');
    r = to / record.schaal;
    for (const i of roots) {
      const node = json.nodes[i];
      if (node.matrix) throw new Error('root node with a matrix');
      if (node.translation) node.translation = node.translation.map((v) => v * r);
      node.scale = (node.scale ?? [1, 1, 1]).map((v) => v * r);
    }
    record.schaal = Number(to.toPrecision(4));
  }

  const nodeFactor = new Map();
  const claim = (map, key, s, what) => {
    if (map.has(key) && Math.abs(map.get(key) - s) > 1e-12) throw new Error(`${what} ${key} shared between roots of different scale`);
    map.set(key, s);
  };
  for (const i of roots) {
    const node = json.nodes[i];
    if (node.matrix) throw new Error('root node with a matrix');
    const sc = node.scale ?? [1, 1, 1];
    if (sc.some((v) => Math.abs(v - sc[0]) > 1e-9 * Math.abs(sc[0]))) throw new Error('root scale is not uniform');
    for (const n of subtree(json, i)) claim(nodeFactor, n, sc[0], 'node');
  }
  const points = new Map();
  for (const a of json.animations ?? []) for (const ch of a.channels) {
    const s = nodeFactor.get(ch.target.node) ?? 1;
    if (!roots.includes(ch.target.node)) continue;
    if (ch.target.path === 'scale' && s !== r) claim(points, a.samplers[ch.sampler].output, r / s, 'accessor');
    if (ch.target.path === 'translation' && r !== 1) claim(points, a.samplers[ch.sampler].output, r, 'accessor');
  }
  for (const [n, s] of nodeFactor) {
    const node = json.nodes[n];
    if (s !== 1 && !roots.includes(n)) {
      if (node.matrix) for (const k of [12, 13, 14]) node.matrix[k] *= s;
      else if (node.translation) node.translation = node.translation.map((v) => v * s);
    }
    if (node.mesh === undefined) continue;
    let m = s;
    if (node.skin !== undefined) {
      const skin = json.skins[node.skin];
      m = nodeFactor.get(skin.joints[0]) ?? 1;
      if (skin.joints.some((j) => (nodeFactor.get(j) ?? 1) !== m)) throw new Error('skin joints under roots of different scale');
      if (m !== 1 && skin.inverseBindMatrices !== undefined) claim(points, skin.inverseBindMatrices, m, 'accessor');
    }
    if (m === 1) continue;
    for (const prim of json.meshes[node.mesh].primitives) {
      claim(points, prim.attributes.POSITION, m, 'accessor');
      for (const t of prim.targets ?? []) if (t.POSITION !== undefined) claim(points, t.POSITION, m, 'accessor');
    }
  }
  for (const a of json.animations ?? []) for (const ch of a.channels) {
    const s = nodeFactor.get(ch.target.node) ?? 1;
    if (s === 1 || ch.target.path !== 'translation' || roots.includes(ch.target.node)) continue;
    claim(points, a.samplers[ch.sampler].output, s, 'accessor');
  }

  const replaced = new Map();
  for (const [index, s] of points) {
    const accessor = json.accessors[index];
    if (accessor.bufferView === undefined && !accessor.sparse) continue;
    if (accessor.componentType !== 5126) throw new Error(`accessor ${index} is not float`);
    const { data } = readAccessor(glb, index);
    const out = new Float32Array(data.length);
    if (accessor.type === 'MAT4') {
      for (let i = 0; i < data.length; i++) out[i] = (i % 16 >= 12 && i % 16 <= 14) ? data[i] * s : data[i];
    } else {
      for (let i = 0; i < data.length; i++) out[i] = data[i] * s;
    }
    replaced.set(index, Buffer.from(out.buffer));
  }
  for (const i of roots) delete json.nodes[i].scale;
  if (replaced.size) {
    repack(glb, replaced);
    fixBounds(glb);
  }
  return replaced.size > 0 || to !== undefined;
}

function stretchGlb(glb, k) {
  const { json } = glb;
  const world = worldMatrices(json);
  const tol = 1e-6;
  json.nodes.forEach((node, i) => {
    const m = world[i];
    if (!m) return;
    if (Math.abs(m[1]) > tol || Math.abs(m[9]) > tol || Math.abs(m[4]) > tol || Math.abs(m[6]) > tol) throw new Error(`node ${i} is turned off the vertical`);
    if (node.matrix) node.matrix[13] *= k;
    else if (node.translation) node.translation[1] *= k;
  });
  const pos = new Set(), nrm = new Set(), anim = new Set();
  json.nodes.forEach((node) => {
    if (node.mesh === undefined) return;
    for (const p of json.meshes[node.mesh].primitives) {
      pos.add(p.attributes.POSITION);
      if (p.attributes.NORMAL !== undefined) nrm.add(p.attributes.NORMAL);
      for (const t of p.targets ?? []) if (t.POSITION !== undefined) pos.add(t.POSITION);
    }
  });
  for (const a of json.animations ?? []) for (const ch of a.channels) {
    if (ch.target.path === 'translation') anim.add(a.samplers[ch.sampler].output);
  }
  const replaced = new Map();
  for (const index of [...pos, ...anim]) {
    const { data } = readAccessor(glb, index);
    const out = new Float32Array(data);
    for (let i = 1; i < out.length; i += 3) out[i] *= k;
    replaced.set(index, Buffer.from(out.buffer));
  }
  for (const index of nrm) {
    const { data } = readAccessor(glb, index);
    const out = new Float32Array(data.length);
    for (let i = 0; i < data.length; i += 3) {
      const x = data[i], y = data[i + 1] / k, z = data[i + 2];
      const l = Math.hypot(x, y, z) || 1;
      out[i] = x / l; out[i + 1] = y / l; out[i + 2] = z / l;
    }
    replaced.set(index, Buffer.from(out.buffer));
  }
  repack(glb, replaced);
  fixBounds(glb);
}

function stretchFlat(glb, fx, fz) {
  const { json } = glb;
  const world = worldMatrices(json);
  const nodes = json.nodes.map((node, i) => ({ node, m: world[i] })).filter((n) => n.node.mesh !== undefined && n.m);
  for (const { m } of nodes) {
    const cols = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]];
    if (cols.some((c) => Math.abs(Math.hypot(...c) - 1) > 1e-4)) throw new Error('mesh node with a scale');
    if (Math.abs(m[1]) > 1e-5 || Math.abs(m[9]) > 1e-5 || Math.abs(m[4]) > 1e-5 || Math.abs(m[6]) > 1e-5) throw new Error('mesh node turned off the vertical');
  }
  const toW = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  const toL = (m, x, y, z) => { x -= m[12]; y -= m[13]; z -= m[14]; return [m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z, m[8] * x + m[9] * y + m[10] * z]; };
  const dW = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z, m[1] * x + m[5] * y + m[9] * z, m[2] * x + m[6] * y + m[10] * z];
  const dL = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z, m[8] * x + m[9] * y + m[10] * z];
  const prims = nodes.flatMap(({ node, m }) => json.meshes[node.mesh].primitives.map((p) => ({ p, m })));
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const { p, m } of prims) {
    const d = readAccessor(glb, p.attributes.POSITION).data;
    for (let i = 0; i < d.length; i += 3) { const w = toW(m, d[i], d[i + 1], d[i + 2]); lo[0] = Math.min(lo[0], w[0]); hi[0] = Math.max(hi[0], w[0]); lo[1] = Math.min(lo[1], w[2]); hi[1] = Math.max(hi[1], w[2]); }
  }
  const cx = (lo[0] + hi[0]) / 2, cz = (lo[1] + hi[1]) / 2;
  const replaced = new Map();
  for (const { p, m } of prims) {
    if (replaced.has(p.attributes.POSITION)) throw new Error('mesh data shared between nodes');
    const d = readAccessor(glb, p.attributes.POSITION).data;
    const out = new Float32Array(d.length);
    for (let i = 0; i < d.length; i += 3) { const w = toW(m, d[i], d[i + 1], d[i + 2]); out.set(toL(m, cx + (w[0] - cx) * fx, w[1], cz + (w[2] - cz) * fz), i); }
    replaced.set(p.attributes.POSITION, Buffer.from(out.buffer));
    if (p.attributes.NORMAL === undefined) continue;
    const n = readAccessor(glb, p.attributes.NORMAL).data;
    const no = new Float32Array(n.length);
    for (let i = 0; i < n.length; i += 3) {
      const w = dW(m, n[i], n[i + 1], n[i + 2]);
      w[0] /= fx; w[2] /= fz;
      const l = Math.hypot(...w) || 1;
      no.set(dL(m, w[0] / l, w[1] / l, w[2] / l), i);
    }
    replaced.set(p.attributes.NORMAL, Buffer.from(no.buffer));
  }
  repack(glb, replaced);
  fixBounds(glb);
}

const ROUND_MAX = 0.12;
const ROUND_TOL = 0.2;
const ROUND_ASPECT = 1.7;
const ROW_GAP = 0.5;

function legStretch(glb, cut, by, from = 0) {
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

const filesIn = (path) => (statSync(path).isDirectory()
  ? readdirSync(path).filter((f) => f.endsWith('.glb')).map((f) => join(path, f))
  : [path]);

const [job, ...args] = process.argv.slice(2);
const take = (name, any = false) => {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const v = Number(args[at + 1]);
  args.splice(at, 2);
  if (any ? Number.isNaN(v) : !(v > 0)) throw new Error(`${name} needs a ${any ? '' : 'positive '}number`);
  return v;
};

const JOBS = {
  scale() {
    const to = take('--to'), by = take('--by');
    if (to !== undefined && by !== undefined) throw new Error('--to or --by, not both');
    return (glb) => {
      const hadScale = glb.json.scenes[glb.json.scene ?? 0].nodes.some((i) => glb.json.nodes[i].scale);
      return scaleGlb(glb, to, by) || hadScale;
    };
  },
  stretch() {
    const x = take('--x') ?? 1, y = take('--y') ?? 1, z = take('--z') ?? 1;
    return (glb) => {
      if (y !== 1) stretchGlb(glb, y);
      if (x !== 1 || z !== 1) stretchFlat(glb, x, z);
      return true;
    };
  },
  legs() {
    const cut = take('--cut', true), by = take('--by', true), from = take('--from', true) ?? 0;
    if (cut === undefined || by === undefined) throw new Error('legs needs --cut and --by');
    return (glb, file) => {
      legStretch(glb, cut, by, from);
      console.log(`${file}: ${from}-${cut} -> ${from}-${(cut + by).toFixed(3)}, ${glb.roundParts} round parts kept`);
      return true;
    };
  },
};

if (!JOBS[job] || !args.length || args.includes('--help')) {
  console.log(HELP);
  process.exit(job === '--help' || args.includes('--help') ? 0 : 1);
}
const edit = JOBS[job]();
let changed = 0, failed = 0;
for (const file of args.flatMap(filesIn)) {
  try {
    const glb = readGlb(file);
    if (job !== 'scale' && glb.json.skins?.length) throw new Error('a model with a skeleton can only be scaled');
    if (edit(glb, file)) { writeGlb(file, glb.json, glb.bin, writeFileSync); changed++; }
  } catch (e) {
    console.error(`${file}: ${e.message}`);
    failed++;
  }
}
console.log(`${changed} changed, ${failed} failed`);
if (failed) process.exitCode = 1;
