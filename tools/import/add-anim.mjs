import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseGlb, readGlb, writeGlb, readAccessor, multiplyMatrix, worldMatrices } from '../../catalog/tools/glb.mjs';

const HELP = `add-anim.mjs: give a one-mesh workfile the skeleton (or animated nodes) and clips of its source model.
  node tools/import/add-anim.mjs <workfile.glb> <source.glb|gltf> [--out <out.glb>] [--check] [--force]
Each workfile vertex takes the bone weights of the nearest source surface in rest pose.
The workfile keeps its mesh; the skeleton and clips are scaled and moved to it.
--check prints the fit and writes nothing. --force writes even when the fit is loose.`;

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? null : args[i + 1]; };
const [workPath, srcPath] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] ?? '').startsWith('--out'));
if (!workPath || !srcPath) { console.log(HELP); process.exit(0); }
const outPath = flag('--out') ?? workPath;
const check = args.includes('--check');

function loadSource(path) {
  if (path.endsWith('.glb')) return readGlb(path);
  const json = JSON.parse(readFileSync(path, 'utf8'));
  const uri = json.buffers[0].uri;
  return { json, bin: uri.startsWith('data:') ? Buffer.from(uri.split(',')[1], 'base64') : readFileSync(join(dirname(path), uri)) };
}

function readFloats(glb, index) {
  const acc = glb.json.accessors[index];
  const r = readAccessor(glb, index);
  if (acc.normalized) {
    const max = { 5121: 255, 5123: 65535, 5120: 127, 5122: 32767 }[acc.componentType];
    for (let i = 0; i < r.data.length; i++) r.data[i] /= max;
  }
  return r;
}

function invert(m) {
  const inv = new Array(16);
  inv[0] = m[5] * m[10] * m[15] - m[5] * m[11] * m[14] - m[9] * m[6] * m[15] + m[9] * m[7] * m[14] + m[13] * m[6] * m[11] - m[13] * m[7] * m[10];
  inv[4] = -m[4] * m[10] * m[15] + m[4] * m[11] * m[14] + m[8] * m[6] * m[15] - m[8] * m[7] * m[14] - m[12] * m[6] * m[11] + m[12] * m[7] * m[10];
  inv[8] = m[4] * m[9] * m[15] - m[4] * m[11] * m[13] - m[8] * m[5] * m[15] + m[8] * m[7] * m[13] + m[12] * m[5] * m[11] - m[12] * m[7] * m[9];
  inv[12] = -m[4] * m[9] * m[14] + m[4] * m[10] * m[13] + m[8] * m[5] * m[14] - m[8] * m[6] * m[13] - m[12] * m[5] * m[10] + m[12] * m[6] * m[9];
  inv[1] = -m[1] * m[10] * m[15] + m[1] * m[11] * m[14] + m[9] * m[2] * m[15] - m[9] * m[3] * m[14] - m[13] * m[2] * m[11] + m[13] * m[3] * m[10];
  inv[5] = m[0] * m[10] * m[15] - m[0] * m[11] * m[14] - m[8] * m[2] * m[15] + m[8] * m[3] * m[14] + m[12] * m[2] * m[11] - m[12] * m[3] * m[10];
  inv[9] = -m[0] * m[9] * m[15] + m[0] * m[11] * m[13] + m[8] * m[1] * m[15] - m[8] * m[3] * m[13] - m[12] * m[1] * m[11] + m[12] * m[3] * m[9];
  inv[13] = m[0] * m[9] * m[14] - m[0] * m[10] * m[13] - m[8] * m[1] * m[14] + m[8] * m[2] * m[13] + m[12] * m[1] * m[10] - m[12] * m[2] * m[9];
  inv[2] = m[1] * m[6] * m[15] - m[1] * m[7] * m[14] - m[5] * m[2] * m[15] + m[5] * m[3] * m[14] + m[13] * m[2] * m[7] - m[13] * m[3] * m[6];
  inv[6] = -m[0] * m[6] * m[15] + m[0] * m[7] * m[14] + m[4] * m[2] * m[15] - m[4] * m[3] * m[14] - m[12] * m[2] * m[7] + m[12] * m[3] * m[6];
  inv[10] = m[0] * m[5] * m[15] - m[0] * m[7] * m[13] - m[4] * m[1] * m[15] + m[4] * m[3] * m[13] + m[12] * m[1] * m[7] - m[12] * m[3] * m[5];
  inv[14] = -m[0] * m[5] * m[14] + m[0] * m[6] * m[13] + m[4] * m[1] * m[14] - m[4] * m[2] * m[13] - m[12] * m[1] * m[6] + m[12] * m[2] * m[5];
  inv[3] = -m[1] * m[6] * m[11] + m[1] * m[7] * m[10] + m[5] * m[2] * m[11] - m[5] * m[3] * m[10] - m[9] * m[2] * m[7] + m[9] * m[3] * m[6];
  inv[7] = m[0] * m[6] * m[11] - m[0] * m[7] * m[10] - m[4] * m[2] * m[11] + m[4] * m[3] * m[10] + m[8] * m[2] * m[7] - m[8] * m[3] * m[6];
  inv[11] = -m[0] * m[5] * m[11] + m[0] * m[7] * m[9] + m[4] * m[1] * m[11] - m[4] * m[3] * m[9] - m[8] * m[1] * m[7] + m[8] * m[3] * m[5];
  inv[15] = m[0] * m[5] * m[10] - m[0] * m[6] * m[9] - m[4] * m[1] * m[10] + m[4] * m[2] * m[9] + m[8] * m[1] * m[6] - m[8] * m[2] * m[5];
  const det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
  return inv.map((x) => x / det);
}

const apply = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

const work = readGlb(workPath);
const wj = work.json;
const meshNodes = wj.nodes.map((n, i) => [n, i]).filter(([n]) => n.mesh !== undefined);
if (meshNodes.length !== 1 || wj.meshes.length !== 1 || wj.meshes[0].primitives.length !== 1) throw new Error(`${workPath}: needs one mesh node with one primitive`);
if (wj.skins?.length || wj.animations?.length) throw new Error(`${workPath}: already has a skin or animations`);
const [meshNode, meshNodeIndex] = meshNodes[0];
const prim = wj.meshes[0].primitives[0];
const workWorld = worldMatrices(wj)[meshNodeIndex];
const WP = readAccessor(work, prim.attributes.POSITION).data;
const WN = prim.attributes.NORMAL === undefined ? null : readAccessor(work, prim.attributes.NORMAL).data;
const nv = WP.length / 3;
const W = new Float64Array(WP.length);
for (let v = 0; v < nv; v++) W.set(apply(workWorld, WP[v * 3], WP[v * 3 + 1], WP[v * 3 + 2]), v * 3);

const src = loadSource(srcPath);
const sj = src.json;
const sWorld = worldMatrices(sj);
const parent = new Array(sj.nodes.length).fill(-1);
sj.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => (parent[c] = i)));
const jointSet = new Set(sj.skins?.length
  ? sj.skins.flatMap((s) => s.joints)
  : sj.nodes.flatMap((n, i) => (n.mesh !== undefined || (sj.animations ?? []).some((a) => a.channels.some((c) => c.target.node === i)) ? [i] : [])));
if (!jointSet.size) throw new Error(`${srcPath}: no skin or animated nodes`);
const jointAncestor = (i) => { for (let p = parent[i]; p >= 0; p = parent[p]) if (jointSet.has(p)) return p; return -1; };

const tri = [];
const vtxPos = [];
const vtxW = [];
const bindWorld = new Map();
const props = new Set();
let bindSpread = 0;
for (const [ni, node] of sj.nodes.entries()) {
  if (node.mesh === undefined || !sWorld[ni]) continue;
  const M = sWorld[ni];
  const skin = node.skin === undefined ? null : sj.skins[node.skin];
  if (skin) {
    const ibm = readAccessor(src, skin.inverseBindMatrices).data;
    skin.joints.forEach((j, k) => {
      const bw = multiplyMatrix(M, invert(Array.from(ibm.slice(k * 16, k * 16 + 16))));
      if (bindWorld.has(j)) for (let q = 0; q < 16; q++) bindSpread = Math.max(bindSpread, Math.abs(bw[q] - bindWorld.get(j)[q]));
      else bindWorld.set(j, bw);
    });
  }
  const rigid = skin ? -1 : jointSet.has(ni) ? ni : jointAncestor(ni);
  if (!skin && rigid < 0) continue;
  if (!skin) props.add(rigid);
  for (const p of sj.meshes[node.mesh].primitives) {
    if ((p.mode ?? 4) !== 4) continue;
    const P = readAccessor(src, p.attributes.POSITION).data;
    const n = P.length / 3;
    const base = vtxPos.length / 3;
    const J = skin && p.attributes.JOINTS_0 !== undefined ? readAccessor(src, p.attributes.JOINTS_0).data : null;
    const Wt = J ? readFloats(src, p.attributes.WEIGHTS_0).data : null;
    for (let v = 0; v < n; v++) {
      vtxPos.push(...apply(M, P[v * 3], P[v * 3 + 1], P[v * 3 + 2]));
      const ws = new Map();
      if (J) for (let k = 0; k < 4; k++) { const w = Wt[v * 4 + k]; if (w > 0) { const jn = skin.joints[J[v * 4 + k]]; ws.set(jn, (ws.get(jn) ?? 0) + w); } }
      else ws.set(`prop:${rigid}`, 1);
      vtxW.push(ws);
    }
    const I = p.indices === undefined ? Array.from({ length: n }, (_, i) => i) : readAccessor(src, p.indices).data;
    for (let t = 0; t < I.length; t += 3) tri.push(base + I[t], base + I[t + 1], base + I[t + 2]);
  }
}
const SP = Float64Array.from(vtxPos);

const box = (A) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < A.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], A[i + k]); hi[k] = Math.max(hi[k], A[i + k]); } return { lo, hi }; };
const usedSrc = new Float64Array(tri.length * 3);
tri.forEach((v, i) => usedSrc.set(SP.subarray(v * 3, v * 3 + 3), i * 3));
const bw = box(W), bs = box(usedSrc);
const scaleHint = wj.asset.extras?.taaleiland?.schaal;
const size = (b) => [0, 1, 2].map((k) => b.hi[k] - b.lo[k]);
const ratios = size(bw).map((s, k) => s / size(bs)[k]);
const spread = Math.max(...ratios) / Math.min(...ratios);
let s = scaleHint && Math.abs(ratios[1] / scaleHint - 1) < 0.01 ? scaleHint : spread < 1.01 ? ratios.reduce((a, b) => a + b) / 3 : ratios[1];
let t = [0, 1, 2].map((k) => (bw.lo[k] + bw.hi[k]) / 2 - s * (bs.lo[k] + bs.hi[k]) / 2);

const cell = Math.max(...size(bs)) / 40;
const grid = new Map();
const gk = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
for (let f = 0; f < tri.length / 3; f++) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let c = 0; c < 3; c++) for (let k = 0; k < 3; k++) { const x = SP[tri[f * 3 + c] * 3 + k]; lo[k] = Math.min(lo[k], x); hi[k] = Math.max(hi[k], x); }
  for (let x = Math.floor(lo[0] / cell); x <= Math.floor(hi[0] / cell); x++)
    for (let y = Math.floor(lo[1] / cell); y <= Math.floor(hi[1] / cell); y++)
      for (let z = Math.floor(lo[2] / cell); z <= Math.floor(hi[2] / cell); z++) {
        const key = `${x},${y},${z}`;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(f);
      }
}

function closestOnTri(p, a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const d = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const d1 = d(ab, ap), d2 = d(ac, ap);
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  const bp = [p[0] - b[0], p[1] - b[1], p[2] - b[2]];
  const d3 = d(ab, bp), d4 = d(ac, bp);
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [1 - v, v, 0]; }
  const cp = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  const d5 = d(ab, cp), d6 = d(ac, cp);
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [1 - w, 0, w]; }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [0, 1 - w, w]; }
  const den = 1 / (va + vb + vc);
  const v = vb * den, w = vc * den;
  return [1 - v - w, v, w];
}

function nearest(p) {
  const cx = Math.floor(p[0] / cell), cy = Math.floor(p[1] / cell), cz = Math.floor(p[2] / cell);
  let best = null;
  for (let r = 0; r < 40 && (!best || best.d > (r - 1) * cell); r++) {
    for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) for (let z = cz - r; z <= cz + r; z++) {
      if (Math.max(Math.abs(x - cx), Math.abs(y - cy), Math.abs(z - cz)) !== r) continue;
      for (const f of grid.get(`${x},${y},${z}`) ?? []) {
        const ids = [tri[f * 3], tri[f * 3 + 1], tri[f * 3 + 2]];
        const [a, b, c] = ids.map((i) => [SP[i * 3], SP[i * 3 + 1], SP[i * 3 + 2]]);
        const bc = closestOnTri(p, a, b, c);
        const q = [0, 1, 2].map((k) => bc[0] * a[k] + bc[1] * b[k] + bc[2] * c[k]);
        const dd = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        if (!best || dd < best.d) best = { d: dd, ids, bc, q };
      }
    }
  }
  return best;
}

const toSrc = (v) => [0, 1, 2].map((k) => (W[v * 3 + k] - t[k]) / s);
for (let pass = 0; pass < 2; pass++) {
  const acc = [0, 0, 0];
  let n = 0;
  for (let v = 0; v < nv; v += Math.max(1, Math.floor(nv / 2000))) {
    const hit = nearest(toSrc(v));
    if (!hit) continue;
    for (let k = 0; k < 3; k++) acc[k] += W[v * 3 + k] - s * hit.q[k] - t[k];
    n++;
  }
  t = t.map((x, k) => x + acc[k] / n);
}

const hits = Array.from({ length: nv }, (_, v) => nearest(toSrc(v)));
const dists = hits.map((h) => (h ? h.d * s : Infinity)).sort((a, b) => a - b);
const pct = (q) => dists[Math.min(dists.length - 1, Math.floor(dists.length * q))];
const extent = Math.max(...size(bw));
const report = { verts: nv, props: props.size, scale: +s.toFixed(4), boxRatio: ratios.map((r) => +r.toFixed(4)), medianOff: +pct(0.5).toFixed(5), p99Off: +pct(0.99).toFixed(5), maxOff: +pct(1).toFixed(5), extent: +extent.toFixed(3), bindSpread: +bindSpread.toFixed(5) };
console.log(JSON.stringify(report));
if (check) process.exit(0);
if (!args.includes('--force') && (report.medianOff > extent * 0.005 || report.p99Off > extent * 0.06)) throw new Error(`${workPath}: workfile does not fit its source (p99 off ${report.p99Off})`);

const copied = new Set();
for (const j of jointSet) for (let p = j; p >= 0 && !copied.has(p); p = parent[p]) copied.add(p);
for (const [ni, node] of sj.nodes.entries()) if (copied.has(ni) && node.mesh !== undefined && !jointSet.has(ni)) copied.delete(ni);
const order = [...copied].sort((a, b) => a - b);

const bufs = [work.bin];
let offset = work.bin.length;
const push = (typed, accessor) => {
  const pad = (4 - (offset % 4)) % 4;
  if (pad) { bufs.push(Buffer.alloc(pad)); offset += pad; }
  const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
  wj.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: buf.length });
  bufs.push(buf);
  offset += buf.length;
  wj.accessors.push({ bufferView: wj.bufferViews.length - 1, ...accessor });
  return wj.accessors.length - 1;
};

function decompose(m) {
  const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
  const r = [m[0] / sx, m[1] / sx, m[2] / sx, m[4] / sy, m[5] / sy, m[6] / sy, m[8] / sz, m[9] / sz, m[10] / sz];
  const tr = r[0] + r[4] + r[8];
  let q;
  if (tr > 0) { const k = Math.sqrt(tr + 1) * 2; q = [(r[5] - r[7]) / k, (r[6] - r[2]) / k, (r[1] - r[3]) / k, k / 4]; }
  else if (r[0] > r[4] && r[0] > r[8]) { const k = Math.sqrt(1 + r[0] - r[4] - r[8]) * 2; q = [k / 4, (r[3] + r[1]) / k, (r[6] + r[2]) / k, (r[5] - r[7]) / k]; }
  else if (r[4] > r[8]) { const k = Math.sqrt(1 + r[4] - r[0] - r[8]) * 2; q = [(r[3] + r[1]) / k, k / 4, (r[7] + r[5]) / k, (r[6] - r[2]) / k]; }
  else { const k = Math.sqrt(1 + r[8] - r[0] - r[4]) * 2; q = [(r[6] + r[2]) / k, (r[7] + r[5]) / k, k / 4, (r[1] - r[3]) / k]; }
  const node = { translation: [m[12], m[13], m[14]], rotation: q };
  const even = Math.max(sx, sy, sz) / Math.min(sx, sy, sz) < 1 + 1e-5;
  const sc = even ? [1, 1, 1].map(() => (sx + sy + sz) / 3) : [sx, sy, sz];
  if (sc.some((x) => Math.abs(x - 1) > 1e-4)) node.scale = sc;
  return node;
}

const base0 = wj.nodes.length;
const newIndex = new Map(order.map((o, k) => [o, base0 + k]));
const restWorld = (o) => (jointSet.has(o) && bindWorld.has(o) ? bindWorld.get(o) : sWorld[o]);
const tops = order.filter((o) => !copied.has(parent[o]));
for (const o of order) {
  const local = copied.has(parent[o]) ? multiplyMatrix(invert(restWorld(parent[o])), restWorld(o)) : restWorld(o);
  const copy = { name: sj.nodes[o].name, ...decompose(local) };
  copy.translation = copy.translation.map((x, k) => x * s + (tops.includes(o) ? t[k] : 0));
  const kids = (sj.nodes[o].children ?? []).filter((c) => copied.has(c)).map((c) => newIndex.get(c));
  if (kids.length) copy.children = kids;
  wj.nodes.push(copy);
}
const rig = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, t[0], t[1], t[2], 1];
const unscale = [1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, 1 / s, 0, 0, 0, 0, 1];
const placed = (m) => multiplyMatrix(multiplyMatrix(rig, m), unscale);
const slots = [];
const jointNodes = [];
const ibmList = [];
for (const j of [...jointSet].filter((x) => copied.has(x)).sort((x, y) => x - y)) {
  slots.push(j);
  jointNodes.push(newIndex.get(j));
  ibmList.push(invert(placed(restWorld(j))));
}
const propMove = new Map([...props].map((p) => [p, multiplyMatrix(placed(restWorld(p)), invert(placed(sWorld[p])))]));
const moved = new Array(nv).fill(null);
const jointSlot = new Map(slots.map((j, k) => [j, k]));
const ibm = new Float32Array(ibmList.length * 16);
ibmList.forEach((m, k) => ibm.set(m, k * 16));

const blend = (v) => {
  const m = new Map();
  hits[v].ids.forEach((id, c) => { for (const [j, w] of vtxW[id]) m.set(j, (m.get(j) ?? 0) + w * hits[v].bc[c]); });
  return [...m].filter(([j, w]) => (jointSlot.has(j) || String(j).startsWith('prop:')) && w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
};
let shellPart = null;
if (!sj.skins?.length) {
  const root = Int32Array.from({ length: nv }, (_, i) => i);
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  const union = (a, b) => { const x = find(a), y = find(b); if (x !== y) root[Math.max(x, y)] = Math.min(x, y); };
  const I = prim.indices === undefined ? Array.from({ length: nv }, (_, i) => i) : readAccessor(work, prim.indices).data;
  for (let k = 0; k < I.length; k += 3) { union(I[k], I[k + 1]); union(I[k + 1], I[k + 2]); }
  const at = new Map();
  for (let v = 0; v < nv; v++) { const key = `${WP[v * 3]},${WP[v * 3 + 1]},${WP[v * 3 + 2]}`; if (at.has(key)) union(v, at.get(key)); else at.set(key, v); }
  const votes = new Map();
  for (let v = 0; v < nv; v++) {
    const part = blend(v)[0]?.[0];
    if (part === undefined) continue;
    const r = find(v);
    if (!votes.has(r)) votes.set(r, new Map());
    votes.get(r).set(part, (votes.get(r).get(part) ?? 0) + 1);
  }
  const winner = new Map([...votes].map(([r, m]) => [r, [...m].sort((a, b) => b[1] - a[1])[0][0]]));
  shellPart = Array.from({ length: nv }, (_, v) => winner.get(find(v)));
}

const J = new Uint16Array(nv * 4);
const Wt = new Float32Array(nv * 4);
for (let v = 0; v < nv; v++) {
  let top = shellPart?.[v] !== undefined ? [[shellPart[v], 1]] : blend(v);
  if (!top.length) {
    const p = toSrc(v);
    let best = -1, bd = Infinity;
    vtxW.forEach((ws, i) => {
      if (![...ws].some(([j, w]) => jointSlot.has(j) && w > 1e-4)) return;
      const d = (SP[i * 3] - p[0]) ** 2 + (SP[i * 3 + 1] - p[1]) ** 2 + (SP[i * 3 + 2] - p[2]) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    top = [...vtxW[best]].filter(([j, w]) => jointSlot.has(j) && w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
  }
  const prop = top.find(([j, w]) => typeof j === 'string' && w > 0.5);
  if (prop) {
    const host = Number(prop[0].slice(5));
    moved[v] = propMove.get(host);
    W.set(apply(moved[v], W[v * 3], W[v * 3 + 1], W[v * 3 + 2]), v * 3);
    top = [[host, 1]];
  }
  top = top.filter(([j]) => typeof j !== 'string');
  const sum = top.reduce((a, [, w]) => a + w, 0) || 1;
  top.forEach(([j, w], k) => { J[v * 4 + k] = jointSlot.get(j); Wt[v * 4 + k] = w / sum; });
}

const overwrite = (index, values) => {
  const acc = wj.accessors[index];
  const view = wj.bufferViews[acc.bufferView];
  if (acc.componentType !== 5126 || (view.byteStride && view.byteStride !== 12)) return false;
  Buffer.from(values.buffer).copy(work.bin, (view.byteOffset ?? 0) + (acc.byteOffset ?? 0));
  return true;
};
if (moved.some(Boolean)) {
  const after = box(W);
  const delta = [(bw.lo[0] + bw.hi[0] - after.lo[0] - after.hi[0]) / 2, bw.lo[1] - after.lo[1], (bw.lo[2] + bw.hi[2] - after.lo[2] - after.hi[2]) / 2];
  for (let v = 0; v < nv; v++) for (let k = 0; k < 3; k++) W[v * 3 + k] += delta[k];
  for (const o of tops) wj.nodes[newIndex.get(o)].translation = wj.nodes[newIndex.get(o)].translation.map((x, k) => x + delta[k]);
  const shift = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -delta[0], -delta[1], -delta[2], 1];
  ibmList.forEach((m, k) => ibm.set(multiplyMatrix(m, shift), k * 16));
}
const pos = new Float32Array(W);
const posBox = box(W);
if (overwrite(prim.attributes.POSITION, pos)) Object.assign(wj.accessors[prim.attributes.POSITION], { min: posBox.lo, max: posBox.hi });
else prim.attributes.POSITION = push(pos, { componentType: 5126, count: nv, type: 'VEC3', min: posBox.lo, max: posBox.hi });
if (WN) {
  const N = new Float32Array(WN.length);
  for (let v = 0; v < nv; v++) { const r = apply(workWorld, WN[v * 3], WN[v * 3 + 1], WN[v * 3 + 2]); const o = [workWorld[12], workWorld[13], workWorld[14]]; let d = [r[0] - o[0], r[1] - o[1], r[2] - o[2]]; if (moved[v]) { const q = apply(moved[v], ...d); d = [q[0] - moved[v][12], q[1] - moved[v][13], q[2] - moved[v][14]]; } const l = Math.hypot(...d) || 1; N.set(d.map((x) => x / l), v * 3); }
  if (!overwrite(prim.attributes.NORMAL, N)) prim.attributes.NORMAL = push(N, { componentType: 5126, count: nv, type: 'VEC3' });
}
prim.attributes.JOINTS_0 = push(J, { componentType: 5123, count: nv, type: 'VEC4' });
prim.attributes.WEIGHTS_0 = push(Wt, { componentType: 5126, count: nv, type: 'VEC4' });
for (const key of ['translation', 'rotation', 'scale', 'matrix']) delete meshNode[key];
meshNode.skin = 0;
wj.skins = [{ name: 'rig', joints: jointNodes, inverseBindMatrices: push(ibm, { componentType: 5126, count: jointNodes.length, type: 'MAT4' }) }];
const scene = wj.scenes[wj.scene ?? 0];
scene.nodes = [meshNodeIndex, ...tops.map((o) => newIndex.get(o))];

const clean = (name) => name.split('|').pop();
const byName = new Map();
for (const a of sj.animations ?? []) {
  const channels = a.channels.filter((c) => copied.has(c.target.node) && c.target.path !== 'weights');
  if (!channels.length) continue;
  const name = clean(a.name ?? 'clip');
  if (byName.has(name) && byName.get(name).channels.length >= channels.length) continue;
  byName.set(name, { a, channels });
}
wj.animations = [];
for (const [name, { a, channels }] of byName) {
  const samplers = [];
  const map = new Map();
  const outCh = channels.map((c) => {
    if (!map.has(c.sampler)) {
      const sm = a.samplers[c.sampler];
      const inp = readAccessor(src, sm.input);
      const out = readFloats(src, sm.output);
      const inAcc = src.json.accessors[sm.input];
      const types = { 1: 'SCALAR', 3: 'VEC3', 4: 'VEC4' };
      const i = push(Float32Array.from(inp.data), { componentType: 5126, count: inp.count, type: 'SCALAR', min: inAcc.min ?? [Math.min(...inp.data)], max: inAcc.max ?? [Math.max(...inp.data)] });
      const o = push(Float32Array.from(out.data, (x) => (c.target.path === 'translation' ? x * s : x)), { componentType: 5126, count: out.count, type: types[out.width] });
      samplers.push({ input: i, output: o, interpolation: sm.interpolation ?? 'LINEAR' });
      map.set(c.sampler, samplers.length - 1);
    }
    return { sampler: map.get(c.sampler), target: { node: newIndex.get(c.target.node), path: c.target.path } };
  });
  wj.animations.push({ name, channels: outCh, samplers });
}

const bin = Buffer.concat(bufs);
wj.buffers[0].byteLength = bin.length;
writeGlb(outPath, wj, bin, writeFileSync);
console.log(`${outPath}: ${jointNodes.length} joints, ${wj.animations.length} clips: ${wj.animations.map((a) => a.name).join(', ')}`);
