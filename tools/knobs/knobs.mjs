#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor, sub, dot, cross, norm } from '../../catalog/tools/glb.mjs';

const HELP = `knobs.mjs --list <workfile.glb>
knobs.mjs --sheet <out.glb> [--style <style>] [--band <wood band>]
knobs.mjs <workfile.glb> --out <file.glb> --plan <plan.json>

One set of knobs and handles in wood, steel and gold, all smooth shaded.
--list prints the loose parts of a model (welded on position) with size and band.
--sheet writes the whole set as one model.
A plan is { "remove": [part numbers], "add": [ { "type": "knob" | "pull",
"mat": "wood" | "steel" | "gold", "style": "ball" | "mushroom" | "egg" | "bead", "at": [x,y,z], "out": [x,y,z], "along": [x,y,z],
"scale": 1, "length": 0.12, "band": "chestnut", "tone": 0.2 } ] }. "at" lies on the surface,
"out" points away from it, "along" is the direction of a pull. "tone" moves
the part darker (up to 0.3) or lighter (down to -0.3) inside its band.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const BANDS = JSON.parse(readFileSync(resolve(ROOT, 'lint', 'materials.json'), 'utf8')).bands;
const MAT_BAND = { steel: 'nickel', gold: 'amber', wood: 'chestnut' };
const STYLES = { ball: 'ball knob, bar between balls', mushroom: 'dome on a stem, arch', egg: 'egg knob, bone bar', bead: 'stacked beads, beaded bar' };
const ROUND = 12;
const ROD = 8;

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
  rows.forEach((row, i) => {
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

function join(...parts) {
  const out = { pos: [], nrm: [], idx: [] };
  for (const p of parts) {
    const base = out.pos.length;
    out.pos.push(...p.pos); out.nrm.push(...p.nrm);
    out.idx.push(...p.idx.map((i) => i + base));
  }
  return out;
}

const move = (p, x) => ({ ...p, pos: p.pos.map((v) => [v[0] + x, v[1], v[2]]) });
const post = (r, top, x) => move(lathe([[r, -0.004], [r, top]], ROD), x);
const foot = (r, x) => move(lathe([[r, -0.004], ...arc(r, r * 0.7, 0.002, 0, 3)], ROD), x);

function bar(h, z, rod, bulbs) {
  const pts = [];
  const steps = Math.max(12, Math.round(h * 2 / 0.012));
  for (let i = 0; i <= steps; i++) {
    const a = (Math.PI * i) / steps;
    const x = -h * Math.cos(a);
    let r = 0;
    if (i > 0 && i < steps) {
      r = rod * Math.min(1, Math.sqrt(Math.max(1 - ((Math.abs(x) - (h - rod)) / rod) ** 2, 0)) || 1);
      if (Math.abs(x) <= h - rod) r = rod;
      for (const [c, R, len] of bulbs) for (const cx of c === 0 ? [0] : [-c, c]) {
        const d = Math.abs(x - cx) / (len ?? R);
        if (d < 1) r = Math.max(r, R * Math.sqrt(1 - d * d));
      }
    }
    pts.push([x, z, r]);
  }
  return tube(pts.filter((p, i) => i === 0 || i === pts.length - 1 || p[2] > 0));
}

function arch(h, rise, r, square) {
  const pts = [[-h, -0.004, r]];
  const steps = 10;
  for (let i = 0; i <= steps; i++) {
    const a = (Math.PI * i) / steps;
    const c = Math.cos(a), sn = Math.sin(a);
    pts.push([-h * Math.sign(c) * Math.abs(c) ** square, rise * sn ** square, r]);
  }
  pts.push([h, -0.004, r]);
  return tube(pts);
}

const KNOBS = {
  ball: {
    wood: () => lathe(arc(0.027, 0.027, 0.021, -1.1, 6)),
    steel: () => lathe([[0.011, -0.004], [0.011, 0.01], ...arc(0.025, 0.017, 0.025, -1.05, 6)]),
    gold: () => lathe([[0.013, -0.004], [0.014, 0.002], [0.011, 0.006], [0.007, 0.008], [0.007, 0.016], ...arc(0.017, 0.017, 0.031, -1.1, 6)]),
  },
  mushroom: {
    wood: () => lathe([[0.014, -0.004], [0.014, 0.01], [0.024, 0.012], ...arc(0.03, 0.02, 0.017, -0.3, 5)]),
    steel: () => lathe([[0.01, -0.004], [0.01, 0.012], [0.021, 0.014], ...arc(0.026, 0.012, 0.018, -0.4, 5)]),
    gold: () => lathe([[0.012, -0.004], [0.013, 0.002], [0.007, 0.006], [0.007, 0.018], [0.014, 0.02], ...arc(0.019, 0.013, 0.024, -0.3, 5)]),
  },
  egg: {
    wood: () => lathe([[0.015, -0.004], [0.022, 0.006], ...arc(0.026, 0.03, 0.016, 0, 5)]),
    steel: () => lathe([[0.01, -0.004], [0.011, 0.008], [0.018, 0.013], ...arc(0.022, 0.026, 0.021, 0, 5)]),
    gold: () => lathe([[0.012, -0.004], [0.012, 0.003], [0.007, 0.006], [0.007, 0.014], [0.012, 0.019], ...arc(0.015, 0.024, 0.026, 0, 5)]),
  },
  bead: {
    wood: () => lathe([[0.02, -0.004], [0.022, 0.004], [0.018, 0.01], ...arc(0.025, 0.025, 0.03, -0.9, 6)]),
    steel: () => lathe([[0.017, -0.004], [0.018, 0.003], [0.01, 0.007], [0.01, 0.012], [0.015, 0.015], [0.01, 0.019], ...arc(0.022, 0.018, 0.034, -1.0, 6)]),
    gold: () => lathe([[0.013, -0.004], [0.013, 0.003], [0.007, 0.006], [0.011, 0.011], [0.007, 0.016], ...arc(0.015, 0.015, 0.029, -1.1, 5), ].slice(0, -1).concat([[0.005, 0.044], ...arc(0.006, 0.006, 0.047, -0.5, 3)])),
  },
};

const PULLS = {
  ball: {
    wood: (h) => bar(h, 0.016, 0.011, [[h - 0.02, 0.02]]),
    steel: (h) => join(bar(h, 0.026, 0.009, [[h - 0.014, 0.014]]), post(0.008, 0.022, -h + 0.014), post(0.008, 0.022, h - 0.014)),
    gold: (h) => join(bar(h, 0.026, 0.0065, [[h - 0.011, 0.011]]), post(0.0065, 0.022, -h + 0.011), post(0.0065, 0.022, h - 0.011), foot(0.011, -h + 0.011), foot(0.011, h - 0.011)),
  },
  mushroom: {
    wood: (h) => arch(h, 0.032, 0.013, 0.8),
    steel: (h) => arch(h, 0.028, 0.009, 0.45),
    gold: (h) => join(arch(h, 0.03, 0.0065, 0.7), foot(0.012, -h), foot(0.012, h)),
  },
  egg: {
    wood: (h) => bar(h, 0.014, 0.01, [[h - 0.03, 0.019, 0.03]]),
    steel: (h) => join(bar(h, 0.026, 0.008, [[h - 0.024, 0.014, 0.024]]), post(0.008, 0.022, -h + 0.026), post(0.008, 0.022, h - 0.026)),
    gold: (h) => join(bar(h, 0.026, 0.0065, [[h - 0.02, 0.011, 0.02]]), post(0.0065, 0.022, -h + 0.022), post(0.0065, 0.022, h - 0.022), foot(0.01, -h + 0.022), foot(0.01, h - 0.022)),
  },
  bead: {
    wood: (h) => bar(h, 0.016, 0.011, [[h - 0.019, 0.019], [0, 0.017]]),
    steel: (h) => join(bar(h, 0.026, 0.009, [[h - 0.013, 0.013], [0, 0.013, 0.02]]), post(0.008, 0.022, -h + 0.013), post(0.008, 0.022, h - 0.013)),
    gold: (h) => join(bar(h, 0.026, 0.0065, [[h - 0.01, 0.01], [0, 0.01], [h * 0.5, 0.009]]), post(0.0065, 0.022, -h + 0.01), post(0.0065, 0.022, h - 0.01), foot(0.01, -h + 0.01), foot(0.01, h - 0.01)),
  },
};

function build(spec) {
  const mat = spec.mat ?? 'wood', style = spec.style ?? 'ball';
  const scale = spec.scale ?? 1;
  const shape = spec.type === 'pull' ? PULLS[style][mat]((spec.length ?? 0.12) / scale / 2) : KNOBS[style][mat]();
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
  const band = flag('--band'), style = flag('--style') ?? 'ball';
  const adds = [];
  ['wood', 'steel', 'gold'].forEach((mat, row) => {
    const y = 0.3 - row * 0.13;
    const b = mat === 'wood' ? band : undefined;
    adds.push({ type: 'knob', mat, style, at: [-0.26, y, 0], band: b });
    adds.push({ type: 'knob', mat, style, at: [-0.17, y, 0], scale: 1.4, band: b });
    adds.push({ type: 'pull', mat, style, at: [-0.04, y, 0], along: [1, 0, 0], length: 0.11, band: b });
    adds.push({ type: 'pull', mat, style, at: [0.17, y, 0], along: [1, 0, 0], length: 0.22, band: b });
  });
  const board = { pos: [[-0.33, -0.03, -0.02], [0.33, -0.03, -0.02], [0.33, 0.38, -0.02], [-0.33, 0.38, -0.02], [-0.33, -0.03, 0], [0.33, -0.03, 0], [0.33, 0.38, 0], [-0.33, 0.38, 0]], idx: [4, 5, 6, 4, 6, 7, 0, 2, 1, 0, 3, 2, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3] };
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
