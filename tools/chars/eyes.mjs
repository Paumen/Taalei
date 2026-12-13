import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGlb, writeGlb } from '../../catalog/tools/glb.mjs';
import { readGlb, meshSoups, islands, colormap } from './glb.mjs';

const HELP = `eyes.mjs [--design=<name>] [kit/character ...]

Replaces the eyes on the head of each human character with a drawn design,
placed where the old eyes sat. With no characters named, does all humans.
Designs: DESIGNS. Run tools/chars/parts.mjs afterwards.`;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const HUMANS = [
  'kay-adventurers/barbarian', 'kay-adventurers/knight', 'kay-adventurers/mage', 'kay-adventurers/ranger', 'kay-adventurers/rogue', 'kay-adventurers/rogue-hooded',
  'taalei-kit/samurai', 'taalei-kit/samurai-elder', 'taalei-kit/guardian', 'taalei-kit/ninja', 'taalei-kit/ninja-master', 'taalei-kit/shaman', 'taalei-kit/shaman-mask',
];
const band = (col, row, v) => [(col + 0.5) / 16, (row + v) / 4];
const INK = band(6, 1, 0.95), CREAM = band(5, 2, 0.05);
const layer = (n) => 0.0012 + n * 0.0011;
const ellipse = (rx, ry, cu = 0, cv = 0, n = 24) => Array.from({ length: n }, (_, k) => { const a = (k / n) * Math.PI * 2; return [cu + Math.cos(a) * rx, cv + Math.sin(a) * ry]; });

export const DESIGNS = {
  bean: (s) => [
    { poly: ellipse(0.0127, 0.0203), off: layer(0), uv: INK },
    { poly: ellipse(0.0045, 0.0053, 0.003 * s, 0.0092, 12), off: layer(1), uv: CREAM },
  ],
  lash: (s) => [...DESIGNS.bean(s), lash(0.0127, 0.0203, 32, 0.0105, 0.35, 0.0085)],
};

function lash(rx, ry, deg, len, bend, width) {
  const a = deg * Math.PI / 180, x = Math.cos(a) * rx, y = Math.sin(a) * ry;
  const nl = Math.hypot(Math.cos(a) / rx, Math.sin(a) / ry), dx = Math.cos(a) / rx / nl, dy = Math.sin(a) / ry / nl;
  const pts = Array.from({ length: 7 }, (_, k) => { const t = k / 6; return [x - dx * 0.001 + (dx + bend * t) * len * t, y - dy * 0.001 + (dy - bend * 0.2 * t) * len * t]; });
  const sides = [[], []];
  pts.forEach((p, k) => {
    const q = pts[Math.min(k + 1, 6)], r = pts[Math.max(k - 1, 0)];
    const l = Math.hypot(q[0] - r[0], q[1] - r[1]), tx = (q[0] - r[0]) / l, ty = (q[1] - r[1]) / l;
    const w = width / 2 * (1 - k / 6) + 0.00005;
    sides[0].push([p[0] - ty * w, p[1] + tx * w]);
    sides[1].push([p[0] + ty * w, p[1] - tx * w]);
  });
  return { strip: sides, off: layer(1), uv: INK };
}

const color = colormap(join(ROOT, 'kits/colormap.png'));
const isSkin = ([r, g, b]) => r > 195 && g > 165 && g < 200 && b > 115 && b < 150 && r - b > 60;
const isEye = (i) => {
  const cx = (i.min[0] + i.max[0]) / 2;
  return i.min[2] > 0.07 && i.min[1] >= 0.44 && i.max[1] < 0.53 && i.max[1] - i.min[1] < 0.06 && Math.abs(cx) >= 0.03;
};

function surface(face, pos, x, y) {
  let best = null;
  for (const t of face.tris) {
    const o = t * 9, a = pos.slice(o, o + 3), b = pos.slice(o + 3, o + 6), c = pos.slice(o + 6, o + 9);
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
    const l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    const z = l1 * a[2] + l2 * b[2] + l3 * c[2];
    if (best && z <= best.z) continue;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    n = n.map((q) => q / len * Math.sign(n[2] || 1));
    best = { z, n, t };
  }
  if (!best) throw new Error(`no face at ${x.toFixed(3)},${y.toFixed(3)}`);
  return best;
}

function drawEyes(face, pos, at, design) {
  const out = [];
  for (const s of [1, -1]) {
    const lift = (u, v, off) => {
      const x = s * (at.x + u), y = at.y + v, h = surface(face, pos, x, y);
      return { p: [x + h.n[0] * off, y + h.n[1] * off, h.z + h.n[2] * off], n: h.n, t: h.t };
    };
    const tri = (a, b, c, uv) => {
      const cz = (b.p[0] - a.p[0]) * (c.p[1] - a.p[1]) - (b.p[1] - a.p[1]) * (c.p[0] - a.p[0]);
      if (Math.abs(cz) > 1e-14) out.push({ v: cz > 0 ? [a, b, c] : [a, c, b], uv });
    };
    for (const el of design(s)) {
      if (el.strip) {
        const [A, B] = el.strip.map((line) => line.map(([u, v]) => lift(u, v, el.off)));
        for (let k = 0; k < A.length - 1; k++) { tri(A[k], B[k], B[k + 1], el.uv); tri(A[k], B[k + 1], A[k + 1], el.uv); }
        continue;
      }
      const cu = el.poly.reduce((q, p) => q + p[0], 0) / el.poly.length, cv = el.poly.reduce((q, p) => q + p[1], 0) / el.poly.length;
      const mid = lift(cu, cv, el.off + 0.0008), rim = el.poly.map(([u, v]) => lift(u, v, el.off));
      rim.forEach((r, k) => tri(mid, r, rim[(k + 1) % rim.length], el.uv));
    }
  }
  return out;
}

function replaceEyes(file, design) {
  const glb = parseGlb(readFileSync(file), file);
  const head = meshSoups(readGlb(file)).find((s) => /_Head$/.test(s.name));
  const isl = islands(head);
  const face = isl.filter((i) => i.max[1] - i.min[1] > 0.2).find((i) => isSkin(color(head.uv[i.tris[0] * 6], head.uv[i.tris[0] * 6 + 1]))) ?? isl[0];
  const eyes = isl.filter(isEye);
  const right = eyes.filter((i) => i.min[0] > 0).sort((a, b) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) - (a.max[0] - a.min[0]) * (a.max[1] - a.min[1]))[0];
  if (!right) throw new Error(`${file}: no eyes found`);
  const at = { x: (right.min[0] + right.max[0]) / 2, y: (right.min[1] + right.max[1]) / 2 };
  const drop = new Set(eyes.flatMap((i) => i.tris));

  const verts = [];
  const vert = (i) => ({ p: [...head.pos.subarray(i * 3, i * 3 + 3)], n: [...head.nrm.subarray(i * 3, i * 3 + 3)], uv: [...head.uv.subarray(i * 2, i * 2 + 2)], j: [...head.joints.subarray(i * 4, i * 4 + 4)], w: [...head.weights.subarray(i * 4, i * 4 + 4)] });
  for (let t = 0; t < head.pos.length / 9; t++) if (!drop.has(t)) for (let k = 0; k < 3; k++) verts.push(vert(t * 3 + k));
  for (const { v, uv } of drawEyes(face, head.pos, at, design)) for (const q of v) {
    const src = vert(q.t * 3);
    verts.push({ p: q.p, n: q.n, uv, j: src.j, w: src.w });
  }

  const key = new Map(), index = [], uniq = [];
  for (const v of verts) {
    const k = [...v.p, ...v.n, ...v.uv].map((x) => x.toFixed(6)).join(',');
    if (!key.has(k)) { key.set(k, uniq.length); uniq.push(v); }
    index.push(key.get(k));
  }

  const json = glb.json;
  const prim = json.meshes[json.nodes[head.nodeIndex].mesh].primitives[0];
  const blobs = [], views = [], accessors = [];
  let offset = 0;
  const addView = (buf, target, stride) => {
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, ...(stride ? { byteStride: stride } : {}), ...(target ? { target } : {}) });
    blobs.push(buf);
    offset += buf.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { blobs.push(Buffer.alloc(pad)); offset += pad; }
    return views.length - 1;
  };
  const replaced = new Set([...Object.values(prim.attributes), prim.indices]);
  const remap = new Map();
  json.accessors.forEach((a, i) => {
    if (replaced.has(i)) return;
    const bv = json.bufferViews[a.bufferView];
    const start = bv.byteOffset ?? 0;
    accessors.push({ ...a, bufferView: addView(Buffer.from(glb.bin.subarray(start, start + bv.byteLength)), bv.target, bv.byteStride) });
    remap.set(i, accessors.length - 1);
  });
  const add = (typed, type, componentType, target, extra = {}) => {
    accessors.push({ bufferView: addView(Buffer.from(typed.buffer), target), componentType, count: typed.length / { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[type], type, ...extra });
    return accessors.length - 1;
  };
  const flat = (f) => uniq.flatMap(f);
  const P = flat((v) => v.p);
  const min = [0, 1, 2].map((a) => Math.min(...uniq.map((v) => v.p[a]))), max = [0, 1, 2].map((a) => Math.max(...uniq.map((v) => v.p[a])));
  const jointType = json.accessors[prim.attributes.JOINTS_0].componentType;
  const attributes = {
    POSITION: add(new Float32Array(P), 'VEC3', 5126, 34962, { min, max }),
    NORMAL: add(new Float32Array(flat((v) => v.n)), 'VEC3', 5126, 34962),
    TEXCOORD_0: add(new Float32Array(flat((v) => v.uv)), 'VEC2', 5126, 34962),
    JOINTS_0: jointType === 5121 ? add(new Uint8Array(flat((v) => v.j)), 'VEC4', 5121, 34962) : add(new Uint16Array(flat((v) => v.j)), 'VEC4', 5123, 34962),
    WEIGHTS_0: add(new Float32Array(flat((v) => v.w)), 'VEC4', 5126, 34962),
  };
  const big = uniq.length > 65535;
  const indices = add(big ? new Uint32Array(index) : new Uint16Array(index), 'SCALAR', big ? 5125 : 5123, 34963);
  for (const m of json.meshes) for (const p of m.primitives) {
    if (p === prim) { p.attributes = attributes; p.indices = indices; continue; }
    for (const k in p.attributes) p.attributes[k] = remap.get(p.attributes[k]);
    if (p.indices != null) p.indices = remap.get(p.indices);
  }
  for (const s of json.skins ?? []) if (s.inverseBindMatrices != null) s.inverseBindMatrices = remap.get(s.inverseBindMatrices);
  for (const an of json.animations ?? []) for (const sm of an.samplers) { sm.input = remap.get(sm.input); sm.output = remap.get(sm.output); }
  json.accessors = accessors;
  json.bufferViews = views;
  const bin = Buffer.concat(blobs);
  json.buffers = [{ byteLength: bin.length }];
  writeGlb(file, json, bin, writeFileSync);
  return { removed: drop.size, added: index.length / 3 - (head.pos.length / 9 - drop.size) };
}

const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log(HELP.replace('DESIGNS', Object.keys(DESIGNS).join(', ')));
  process.exit(0);
}
const name = args.find((a) => a.startsWith('--design='))?.split('=')[1] ?? 'bean';
const design = DESIGNS[name];
if (!design) throw new Error(`unknown design ${name}`);
const targets = args.filter((a) => !a.startsWith('--'));
for (const c of targets.length ? targets : HUMANS) console.log(c, JSON.stringify(replaceEyes(join(ROOT, 'kits/workfiles', `${c}.glb`), design)));
