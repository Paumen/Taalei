#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor, sub, dot, cross, norm } from '../../catalog/tools/glb.mjs';

const HELP = `knobs.mjs --list <workfile.glb>
knobs.mjs --sheet <out.glb> [--piece <piece>] [--mat <material>] [--band <wood band>]
knobs.mjs <workfile.glb> --out <file.glb> --plan <plan.json>

One set of knobs and handles in wood, steel and gold, all smooth shaded.
--list prints the loose parts of a model (welded on position) with size and band.
--sheet writes the whole set as one model.
A plan is { "remove": [part numbers], "add": [ { "type": "knob" | "doorknob" | "dial" | "pull" | "lever" | "ring",
"mat": "wood" | "steel" | "gold", "at": [x,y,z], "out": [x,y,z], "along": [x,y,z],
"scale": 1, "length": 0.12, "band": "chestnut", "tone": 0.2 } ] }. "at" lies on the surface,
"out" points away from it, "along" is the direction of a pull or lever and the
way a ring hangs. "tone" moves
the part darker (up to 0.3) or lighter (down to -0.3) inside its band.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BANDS = JSON.parse(readFileSync(resolve(ROOT, 'lint', 'materials.json'), 'utf8')).bands;
const MAT_BAND = { steel: 'nickel', gold: 'amber', wood: 'chestnut' };
const ROUND = 14;
const ROD = 8;
const MAT = {
  wood: { ball: 0.026, squash: 1, rod: 0.014, neck: 0.014, stand: 0.003, collar: 0, bead: 0 },
  steel: { ball: 0.024, squash: 0.86, rod: 0.012, neck: 0.011, stand: 0.007, collar: 0.005, bead: 0 },
  gold: { ball: 0.021, squash: 1, rod: 0.009, neck: 0.008, stand: 0.009, collar: 0.004, bead: 0 },
};
const PIECES = ['knob', 'doorknob', 'dial', 'pull', 'lever', 'ring'];

function arc(radial, axial, zc, from, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + ((Math.PI / 2 - from) * i) / steps;
    out.push([i === steps ? 0 : radial * Math.cos(a), zc + axial * Math.sin(a)]);
  }
  return out;
}

function shade(mesh) {
  const nrm = mesh.pos.map(() => [0, 0, 0]);
  for (let t = 0; t < mesh.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => mesh.pos[mesh.idx[t + j]]);
    const n = cross(sub(b, a), sub(c, a));
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) nrm[mesh.idx[t + j]][k] += n[k];
  }
  return { ...mesh, nrm: nrm.map(norm) };
}

function grid(rows, sides, point) {
  const pos = [], idx = [], start = [];
  rows.forEach((row) => {
    start.push(pos.length);
    const n = row.r === 0 ? 1 : sides;
    for (let s = 0; s < n; s++) pos.push(point(row, (s / sides) * Math.PI * 2));
  });
  for (let i = 0; i + 1 < rows.length; i++) {
    const lo = rows[i].r === 0, hi = rows[i + 1].r === 0;
    if (lo && hi) continue;
    for (let s = 0; s < sides; s++) {
      const n = (s + 1) % sides;
      const a = start[i] + (lo ? 0 : s), b = start[i] + (lo ? 0 : n);
      const c = start[i + 1] + (hi ? 0 : s), d = start[i + 1] + (hi ? 0 : n);
      if (lo) idx.push(a, d, c);
      else if (hi) idx.push(a, b, c);
      else idx.push(a, b, c, b, d, c);
    }
  }
  return shade({ pos, idx });
}

function lathe(profile, sides = ROUND) {
  return grid(profile.map(([r, z]) => ({ r, z })), sides, (row, t) => [row.r * Math.cos(t), row.r * Math.sin(t), row.z]);
}

function tube(points, sides = ROD) {
  const rows = points.map(([x, z, r], i) => {
    const a = points[Math.max(i - 1, 0)], b = points[Math.min(i + 1, points.length - 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { r, x, z, ux: -(b[1] - a[1]) / l, uz: (b[0] - a[0]) / l };
  });
  return grid(rows, sides, (row, t) => [row.x + row.ux * row.r * Math.sin(t), row.r * Math.cos(t), row.z + row.uz * row.r * Math.sin(t)]);
}

function torus(R, r, cx, z, around = 16, sides = 6) {
  const pos = [], nrm = [], idx = [];
  for (let i = 0; i < around; i++) {
    const a = (i / around) * Math.PI * 2;
    for (let s = 0; s < sides; s++) {
      const t = (s / sides) * Math.PI * 2;
      const n = [Math.cos(a) * Math.cos(t), Math.sin(a) * Math.cos(t), Math.sin(t)];
      pos.push([cx + Math.cos(a) * R + n[0] * r, Math.sin(a) * R + n[1] * r, z + n[2] * r]);
      nrm.push(n);
    }
  }
  for (let i = 0; i < around; i++) for (let s = 0; s < sides; s++) {
    const a = i * sides + s, b = i * sides + ((s + 1) % sides);
    const c = ((i + 1) % around) * sides + s, d = ((i + 1) % around) * sides + ((s + 1) % sides);
    idx.push(a, c, b, b, c, d);
  }
  return { pos, nrm, idx };
}

function join(...parts) {
  const out = { pos: [], nrm: [], idx: [] };
  for (const p of parts) {
    const base = out.pos.length;
    out.pos.push(...p.pos); out.nrm.push(...p.nrm);
    out.idx.push(...p.idx.map((i) => i + base));
  }
  return out;
}

const move = (p, x, z = 0) => ({ ...p, pos: p.pos.map((v) => [v[0] + x, v[1], v[2] + z]) });
const size = (p, k) => ({ ...p, pos: p.pos.map((v) => v.map((x) => x * k)) });

function stem(m, top, sides = ROD) {
  const base = m.collar ? [[m.neck + m.collar, -0.004], [m.neck + m.collar, 0.002], [m.neck + m.collar * 0.6, 0.006], [m.neck, 0.008]] : [[m.neck, -0.004]];
  return [...base, [m.neck, Math.max(top, 0.009)]];
}

function head(m, radial, axial, zc, from) {
  const cap = arc(radial, axial, zc, from, 5);
  if (!m.bead) return cap;
  const tip = zc + axial;
  return [...cap.slice(0, -1), [m.bead * 0.7, tip - 0.001], ...arc(m.bead, m.bead, tip + m.bead * 0.7, -0.6, 3)];
}

function knob(m, rose) {
  const zc = m.stand + m.ball * m.squash + (rose ? 0.006 : 0);
  const from = -Math.acos(Math.min(m.neck / m.ball, 1));
  const foot = rose ? [[m.ball * 0.9, -0.004], [m.ball * 0.9, 0.001], [m.ball * 0.7, 0.006], [m.neck, 0.008]] : stem(m, 0).slice(0, -1);
  return lathe([...foot, ...head(m, m.ball, m.ball * m.squash, zc, from)]);
}

function dial(m) {
  const r = m.ball * 0.95, high = m.ball * 0.55 * m.squash + 0.004;
  const base = m.collar ? [[r + m.collar * 0.6, -0.004], [r + m.collar * 0.6, 0.003], [r * 0.96, 0.006]] : [[r * 0.9, -0.004]];
  const body = lathe([...base, ...arc(r, high, 0.006, 0, 4)]);
  const mark = Math.max(m.rod * 0.55, 0.006);
  const pointer = tube([[0, 0, 0], [mark * 0.6, 0, mark], [r * 0.75 - mark * 0.6, 0, mark], [r * 0.75, 0, 0]].map(([x, z, rr]) => [x, 0.006 + high * Math.sqrt(Math.max(1 - (x / r) ** 2, 0)) + z, rr]), 6);
  return m.bead ? join(body, pointer, move(lathe(arc(m.bead, m.bead, 0, -1.2, 3), ROD), 0, 0.006 + high + m.bead * 0.6)) : join(body, pointer);
}

function bar(h, z, m) {
  const pts = [], rod = m.rod, end = m.bead ? m.bead + rod * 0.55 : 0;
  const steps = end ? 6 : 3;
  const profile = (x) => {
    const d = h - Math.abs(x);
    let r = d >= rod ? rod : rod * Math.sqrt(Math.max(1 - ((rod - d) / rod) ** 2, 0));
    if (end) { const e = Math.abs(Math.abs(x) - (h - end)) / end; if (e < 1) r = Math.max(r, end * Math.sqrt(1 - e * e)); }
    return r;
  };
  const cap = Math.max(rod, end * 2);
  const xs = [];
  for (let i = 0; i <= steps; i++) xs.push(-h + cap * (1 - Math.cos((Math.PI / 2) * (i / steps))));
  const all = [...xs, ...xs.map((x) => -x).reverse()];
  all.forEach((x, i) => pts.push([x, z, i === 0 || i === all.length - 1 ? 0 : profile(x)]));
  return tube(pts);
}

function pull(m, h) {
  const z = m.stand + 0.014 + m.rod;
  const inset = Math.min(m.rod * 2.4 + (m.bead ? m.bead * 2 : 0), h * 0.5);
  const thin = { ...m, neck: Math.max(m.rod * 0.72, 0.0065), collar: m.collar * 0.7 };
  const post = (x) => move(lathe(stem(thin, z), ROD), x);
  return join(bar(h, z, m), post(-h + inset), post(h - inset));
}

function lever(m, h) {
  const z = m.stand + 0.016 + m.rod;
  const rose = lathe([[m.ball * 0.9, -0.004], [m.ball * 0.9, 0.001], ...arc(m.ball * 0.9, 0.009, 0.001, 0, 3).slice(1, -1), [m.neck, 0.009], [m.neck, z]], ROUND);
  return join(rose, move(bar(h, z, m), h - m.rod * 1.6));
}

function ring(m) {
  const minor = Math.max(m.rod * 0.72, 0.0065), R = 0.034;
  const boss = lathe([...stem(m, 0).slice(0, -1), ...arc(m.ball * 0.62, m.ball * 0.62 * m.squash, m.stand + 0.012, -0.9, 4)]);
  const loop = torus(R, minor, R + m.neck * 0.4, minor + 0.003);
  if (!m.bead) return join(boss, loop);
  return join(boss, loop, move(lathe(arc(m.bead * 1.5, m.bead * 1.5, 0, -1.4, 4), ROD), 2 * R + m.neck * 0.4, minor + 0.003));
}

function build(spec) {
  const mat = spec.mat ?? 'wood', m = MAT[mat];
  const scale = spec.scale ?? 1;
  const half = (spec.length ?? 0.12) / scale / 2;
  const shape = { knob: () => knob(m), doorknob: () => size(knob(m, true), 1.3), dial: () => dial(m), pull: () => pull(m, half), lever: () => lever(m, half), ring: () => ring(m) }[spec.type]();
  const out = norm(spec.out ?? [0, 0, 1]);
  let along = spec.along ?? (Math.abs(out[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]);
  along = norm(sub(along, out.map((v) => v * dot(along, out))));
  const third = cross(out, along);
  const at = spec.at ?? [0, 0, 0];
  const turn = (v) => [0, 1, 2].map((k) => along[k] * v[0] + third[k] * v[1] + out[k] * v[2]);
  const pos = shape.pos.map((v) => turn(v.map((x) => x * scale)).map((x, k) => x + at[k]));
  const nrm = shape.nrm.map((v) => norm(turn(v)));
  const ys = pos.map((v) => v[1]);
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const [col, row] = BANDS[spec.band ?? MAT_BAND[mat]].split(',').map(Number);
  const uv = pos.map((v, i) => {
    const high = hi > lo ? (v[1] - lo) / (hi - lo) : 0.5;
    const t = 0.62 + (spec.tone ?? 0) - 0.3 * high - 0.12 * Math.max(dot(nrm[i], out), 0);
    return [(col + 0.5) / 16, (row + Math.min(Math.max(t, 0.05), 0.95)) / 4];
  });
  return { pos, nrm, uv, idx: shape.idx };
}

function readPrim(glb, prim) {
  const get = (i) => { const a = readAccessor(glb, i); const o = []; for (let k = 0; k < a.count; k++) o.push([...a.data.subarray(k * a.width, (k + 1) * a.width)]); return o; };
  const pos = get(prim.attributes.POSITION);
  const nrm = get(prim.attributes.NORMAL);
  const uv = get(prim.attributes.TEXCOORD_0);
  const idx = prim.indices === undefined ? pos.map((_, i) => i) : [...readAccessor(glb, prim.indices).data];
  return { pos, nrm, uv, idx };
}

function parts(mesh) {
  const key = (v) => v.map((x) => Math.round(x * 5000)).join(',');
  const ids = new Map();
  const of = mesh.pos.map((v) => { const k = key(v); if (!ids.has(k)) ids.set(k, ids.size); return ids.get(k); });
  const parent = [...Array(ids.size).keys()];
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (let t = 0; t < mesh.idx.length; t += 3) {
    const a = find(of[mesh.idx[t]]);
    for (const j of [1, 2]) { const b = find(of[mesh.idx[t + j]]); if (a !== b) parent[b] = a; }
  }
  const groups = new Map();
  for (let t = 0; t < mesh.idx.length; t += 3) {
    const root = find(of[mesh.idx[t]]);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(t);
  }
  return [...groups.values()].map((tris, n) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const cells = new Set();
    for (const t of tris) for (let j = 0; j < 3; j++) {
      const i = mesh.idx[t + j];
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], mesh.pos[i][k]); hi[k] = Math.max(hi[k], mesh.pos[i][k]); }
      cells.add(`${Math.floor(mesh.uv[i][0] * 16)},${Math.floor(mesh.uv[i][1] * 4)}`);
    }
    return { n: n + 1, tris, lo, hi, cells: [...cells] };
  });
}

function pack(glb, prim, mesh) {
  const { json } = glb;
  const f32 = (rows, w) => { const b = Buffer.alloc(rows.length * w * 4); rows.forEach((r, i) => r.forEach((x, k) => b.writeFloatLE(x, (i * w + k) * 4))); return b; };
  const big = mesh.pos.length > 65535;
  const ib = Buffer.alloc(mesh.idx.length * (big ? 4 : 2));
  mesh.idx.forEach((x, i) => (big ? ib.writeUInt32LE(x, i * 4) : ib.writeUInt16LE(x, i * 2)));
  const chunks = [glb.bin];
  let size = glb.bin.length;
  const view = (buf, target) => {
    const pad = (4 - (size % 4)) % 4;
    if (pad) { chunks.push(Buffer.alloc(pad)); size += pad; }
    json.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: buf.length, target });
    chunks.push(buf); size += buf.length;
    return json.bufferViews.length - 1;
  };
  const acc = (def) => { json.accessors.push(def); return json.accessors.length - 1; };
  const lo = [0, 1, 2].map((k) => Math.min(...mesh.pos.map((v) => v[k])));
  const hi = [0, 1, 2].map((k) => Math.max(...mesh.pos.map((v) => v[k])));
  const fr = (rows) => rows.map((r) => r.map(Math.fround));
  prim.attributes.POSITION = acc({ bufferView: view(f32(mesh.pos, 3), 34962), componentType: 5126, count: mesh.pos.length, type: 'VEC3', min: fr([lo])[0], max: fr([hi])[0] });
  prim.attributes.NORMAL = acc({ bufferView: view(f32(mesh.nrm, 3), 34962), componentType: 5126, count: mesh.nrm.length, type: 'VEC3' });
  prim.attributes.TEXCOORD_0 = acc({ bufferView: view(f32(mesh.uv, 2), 34962), componentType: 5126, count: mesh.uv.length, type: 'VEC2' });
  prim.indices = acc({ bufferView: view(ib, 34963), componentType: big ? 5125 : 5123, count: mesh.idx.length, type: 'SCALAR' });
  glb.bin = Buffer.concat(chunks);
  json.buffers[0].byteLength = glb.bin.length;
}

function mainPrim(glb) {
  const prims = glb.json.meshes.flatMap((m) => m.primitives);
  return prims.reduce((a, b) => (glb.json.accessors[b.attributes.POSITION].count > glb.json.accessors[a.attributes.POSITION].count ? b : a));
}

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
if (!args.length || args.includes('--help')) { console.log(HELP); process.exit(0); }

if (args[0] === '--list') {
  const glb = readGlb(args[1]);
  const mesh = readPrim(glb, mainPrim(glb));
  const cellName = new Map(Object.entries(BANDS).filter(([, c]) => c).map(([b, c]) => [c, b]));
  for (const p of parts(mesh)) {
    const size = p.hi.map((v, k) => (v - p.lo[k]).toFixed(3)).join(' x ');
    const mid = p.hi.map((v, k) => ((v + p.lo[k]) / 2).toFixed(3)).join(', ');
    console.log(`${String(p.n).padStart(3)}  ${String(p.tris.length).padStart(5)} tris  ${size}  at ${mid}  ${p.cells.map((c) => cellName.get(c) ?? c).join(' ')}`);
  }
} else if (args[0] === '--sheet') {
  const band = flag('--band'), only = flag('--piece'), one = flag('--mat');
  const adds = [];
  const list = only ? [only] : PIECES;
  const wide = 0.2, tall = 0.11;
  const mats = one ? [one] : ['wood', 'steel', 'gold'];
  list.forEach((type, row) => mats.forEach((mat, col) => {
    const at = [(col - (mats.length - 1) / 2) * wide, (list.length - 1 - row) * tall + 0.05, 0];
    const b = mat === 'wood' ? band : undefined;
    if (type === 'pull') {
      adds.push({ type, mat, at: [at[0], at[1] + 0.02, 0], along: [1, 0, 0], length: 0.1, band: b });
      adds.push({ type, mat, at: [at[0], at[1] - 0.025, 0], along: [1, 0, 0], length: 0.17, band: b });
    } else if (type === 'lever') adds.push({ type, mat, at: [at[0] - 0.04, at[1], 0], along: [1, 0, 0], length: 0.09, band: b });
    else if (type === 'ring') adds.push({ type, mat, at: [at[0], at[1] + 0.035, 0], along: [0, -1, 0], band: b });
    else adds.push({ type, mat, at, band: b });
  }));
  const x1 = mats.length * wide / 2 + 0.01, y0 = -0.01, y1 = list.length * tall;
  const board = { pos: [[-x1, y0, -0.02], [x1, y0, -0.02], [x1, y1, -0.02], [-x1, y1, -0.02], [-x1, y0, 0], [x1, y0, 0], [x1, y1, 0], [-x1, y1, 0]], idx: [4, 5, 6, 4, 6, 7, 0, 2, 1, 0, 3, 2, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3] };
  const flat = { pos: [], nrm: [], uv: [], idx: [] };
  for (let t = 0; t < board.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => board.pos[board.idx[t + j]]);
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const v of [a, b, c]) { flat.idx.push(flat.pos.length); flat.pos.push(v); flat.nrm.push(n); flat.uv.push([5.5 / 16, 2.3 / 4]); }
  }
  const all = [flat, ...adds.map(build)];
  const mesh = { pos: [], nrm: [], uv: [], idx: [] };
  for (const p of all) { const base = mesh.pos.length; mesh.pos.push(...p.pos); mesh.nrm.push(...p.nrm); mesh.uv.push(...p.uv); mesh.idx.push(...p.idx.map((i) => i + base)); }
  const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name: 'knobs', mesh: 0 }], meshes: [{ primitives: [{ attributes: {}, material: 0 }] }], materials: [{ name: 'colormap', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 } }], textures: [{ source: 0, sampler: 0 }], samplers: [{ magFilter: 9728, minFilter: 9728 }], images: [{ uri: 'Textures/colormap.png' }], accessors: [], bufferViews: [], buffers: [{ byteLength: 0 }] };
  const glb = { json, bin: Buffer.alloc(0) };
  pack(glb, json.meshes[0].primitives[0], mesh);
  writeGlb(args[1], glb.json, glb.bin, writeFileSync);
  adds.forEach((a) => console.log(a.type, a.mat, a.scale ?? 1, a.length ?? '', build(a).idx.length / 3, 'tris'));
} else {
  const out = flag('--out'), plan = JSON.parse(readFileSync(flag('--plan'), 'utf8'));
  const glb = readGlb(args[0]);
  const prim = mainPrim(glb);
  const mesh = readPrim(glb, prim);
  const gone = new Set((plan.remove ?? []));
  const idx = [];
  for (const p of parts(mesh)) if (!gone.has(p.n)) for (const t of p.tris) idx.push(mesh.idx[t], mesh.idx[t + 1], mesh.idx[t + 2]);
  const used = new Map();
  const next = { pos: [], nrm: [], uv: [], idx: [] };
  for (const i of idx) {
    if (!used.has(i)) { used.set(i, next.pos.length); next.pos.push(mesh.pos[i]); next.nrm.push(mesh.nrm[i]); next.uv.push(mesh.uv[i]); }
    next.idx.push(used.get(i));
  }
  for (const spec of plan.add ?? []) {
    const p = build(spec), base = next.pos.length;
    next.pos.push(...p.pos); next.nrm.push(...p.nrm); next.uv.push(...p.uv); next.idx.push(...p.idx.map((i) => i + base));
  }
  pack(glb, prim, next);
  writeGlb(out, glb.json, glb.bin, writeFileSync);
  console.log(`${out}: ${mesh.idx.length / 3} -> ${next.idx.length / 3} tris`);
}
