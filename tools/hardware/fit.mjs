#!/usr/bin/env node
import { readdirSync, writeFileSync } from 'node:fs';
import { readGlb, writeGlb, cross, sub, norm } from '../../catalog/tools/glb.mjs';
import { load, shells, workfile, ROOT } from './mesh.mjs';

function shade(mesh) {
  const nrm = mesh.pos.map(() => [0, 0, 0]);
  for (let t = 0; t < mesh.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => mesh.pos[mesh.idx[t + j]]);
    const n = cross(sub(b, a), sub(c, a));
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) nrm[mesh.idx[t + j]][k] += n[k];
  }
  return { ...mesh, nrm: nrm.map(norm) };
}

const pieces = new Map();
const piece = (name) => {
  if (!pieces.has(name)) {
    const { glb, prims } = load(`${ROOT}kits/hardware/${name}.glb`);
    const p = prims[0], idx = [];
    for (let t = 0; t < p.idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => p.pos[p.idx[t + j]]), n = cross(sub(b, a), sub(c, a)), l = Math.hypot(...n);
      if (l < 1e-10 || (Math.max(a[2], b[2], c[2]) < 0.0005 && n[2] < -0.9 * l)) continue;
      idx.push(p.idx[t], p.idx[t + 1], p.idx[t + 2]);
    }
    const keep = [...new Set(idx)], at = new Map(keep.map((v, i) => [v, i]));
    pieces.set(name, { ...p, pos: keep.map((v) => p.pos[v]), uv: keep.map((v) => p.uv[v]), idx: idx.map((v) => at.get(v)), ...glb.json.asset.extras.hardware });
  }
  return pieces.get(name);
};

function shape(p, slot) {
  let pos = p.pos;
  let idx = p.idx;
  if (slot.mirror) { pos = pos.map(([x, y, z]) => [-x, y, z]); idx = idx.flatMap((_, i, a) => (i % 3 ? [] : [a[i], a[i + 2], a[i + 1]])); }
  const { right, out, at } = slot, up = cross(out, right);
  const m = (v) => [0, 1, 2].map((k) => right[k] * v[0] + up[k] * v[1] + out[k] * v[2]);
  pos = pos.map((v) => m(v).map((x, k) => x + at[k]));
  return { pos, idx, uv: p.uv, nrm: shade({ pos, idx }).nrm };
}

export const footprint = (slot) => shape(piece(slot.piece), slot).pos;

function invert(w) {
  const r = [[w[0], w[4], w[8]], [w[1], w[5], w[9]], [w[2], w[6], w[10]]];
  const det = r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1]) - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0]) + r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0]);
  const c = (a, b) => (r[(a + 1) % 3][(b + 1) % 3] * r[(a + 2) % 3][(b + 2) % 3] - r[(a + 1) % 3][(b + 2) % 3] * r[(a + 2) % 3][(b + 1) % 3]) / det;
  const inv = [0, 1, 2].map((i) => [0, 1, 2].map((j) => c(j, i)));
  return { point: (v) => inv.map((row) => row[0] * (v[0] - w[12]) + row[1] * (v[1] - w[13]) + row[2] * (v[2] - w[14])), dir: (v) => inv.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]) };
}

export function fit(id, slots) {
  const { glb, prims } = load(workfile(id)), { json } = glb;
  slots ??= json.asset.extras?.hardware ?? [];
  const edits = prims.map((p) => ({ p, gone: new Set(), add: [], parts: shells(p) }));
  for (const slot of slots) {
    let home = edits[0];
    const now = new Set();
    const [lo, hi] = slot.box ?? [[0, 0, 0], [-1, -1, -1]];
    for (const e of edits) for (const o of e.parts) {
      if (![0, 1, 2].every((k) => o.lo[k] >= lo[k] - 0.001 && o.hi[k] <= hi[k] + 0.001)) continue;
      for (const v of o.verts) { e.gone.add(v); now.add(`${edits.indexOf(e)}:${v}`); }
      home = e;
    }
    const ax0 = slot.out[0] ? 0 : 2, dir0 = slot.out[ax0];
    for (const e of edits) {
      if (!slot.box) break;
      const p = e.p, plane = slot.through ? slot.at[ax0] : dir0 > 0 ? lo[ax0] : hi[ax0];
      const hidden = (q) => { for (const { p, gone } of edits) for (let t = 0; t < p.idx.length; t += 3) { if (gone.has(p.idx[t])) continue; const tri = [0, 1, 2].map((j) => p.pos[p.idx[t + j]]); const [u, w] = ax0 === 0 ? [1, 2] : [0, 1]; const den = (tri[1][u] - tri[0][u]) * (tri[2][w] - tri[0][w]) - (tri[1][w] - tri[0][w]) * (tri[2][u] - tri[0][u]); if (Math.abs(den) < 1e-12) continue; const b = [[tri[1], tri[2]], [tri[2], tri[0]], [tri[0], tri[1]]].map(([a, c]) => ((a[u] - q[u]) * (c[w] - q[w]) - (a[w] - q[w]) * (c[u] - q[u])) / den); if (b.some((x) => x < -1e-6)) continue; const z = b[0] * tri[0][ax0] + b[1] * tri[1][ax0] + b[2] * tri[2][ax0]; if (Math.abs(z - plane) < 0.004) return true; } return false; };
      const face = [];
      for (let t = 0; t < p.idx.length; t += 3) {
        if (!now.has(`${edits.indexOf(e)}:${p.idx[t]}`)) continue;
        const tri = [0, 1, 2].map((j) => p.pos[p.idx[t + j]]), n = cross(tri[1].map((v, k) => v - tri[0][k]), tri[2].map((v, k) => v - tri[0][k]));
        if (n[ax0] * dir0 > 0.5 * Math.hypot(...n)) face.push(tri);
      }
      const holes = face.filter((tri) => !hidden(tri[0].map((_, k) => (tri[0][k] + tri[1][k] + tri[2][k]) / 3)));
      if (!holes.length) continue;
      const mid = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
      let uv = null, gap = Infinity;
      for (const { p, gone } of edits) for (let i = 0; i < p.pos.length; i++) {
        if (gone.has(i) || Math.abs(p.pos[i][ax0] - plane) > 0.004 || p.nrm[i][ax0] * dir0 < 0.7) continue;
        const dd = Math.hypot(...[0, 1, 2].map((k) => (k === ax0 ? 0 : p.pos[i][k] - mid[k])));
        if (dd < gap) { gap = dd; uv = p.uv[i]; }
      }
      if (!uv) continue;
      const seen = new Set(), pos = holes.map((tri) => tri.map((v) => v.map((x, k) => (k === ax0 ? plane : x)))).filter((tri) => { const k = tri.map((v) => v.map((x) => x.toFixed(4)).join()).sort().join('|'); return !seen.has(k) && seen.add(k); }).flat();
      e.add.push({ pos, idx: pos.map((_, i) => i), uv: pos.map(() => uv), nrm: pos.map(() => slot.out) });
    }
    const kept = edits.flatMap((e) => { const out = []; for (let t = 0; t < e.p.idx.length; t += 3) if (!e.gone.has(e.p.idx[t])) out.push([0, 1, 2].map((j) => e.p.pos[e.p.idx[t + j]])); for (const a of e.add) for (let t = 0; t < a.idx.length; t += 3) out.push([0, 1, 2].map((j) => a.pos[a.idx[t + j]])); return out; });
    const raw = piece(slot.piece), feet = raw.pos.map((v, i) => [v, i]).filter(([v]) => v[2] < 0.003).map(([, i]) => i);
    const probe = shape(raw, { ...slot, at: [0, 0, 0] }), ax = slot.out[0] ? 0 : 2, dir = slot.out[ax], [u, w] = ax === 0 ? [1, 2] : [0, 1];
    const lift = [];
    for (const i of feet.filter((_, n) => n % 3 === 0)) {
      const f = probe.pos[i].map((x, k) => x + slot.at[k]);
      let best = null;
      for (const [a, b, c] of kept) {
        const den = (b[u] - a[u]) * (c[w] - a[w]) - (b[w] - a[w]) * (c[u] - a[u]);
        if (Math.abs(den) < 1e-12) continue;
        const q = [[b, c], [c, a], [a, b]].map(([p1, p2]) => ((p1[u] - f[u]) * (p2[w] - f[w]) - (p1[w] - f[w]) * (p2[u] - f[u])) / den);
        if (q.some((x) => x < 0)) continue;
        const d = (q[0] * a[ax] + q[1] * b[ax] + q[2] * c[ax] - f[ax]) * dir;
        if (d < 0.08 && d > -0.03 && (best === null || d > best)) best = d;
      }
      if (best !== null) lift.push(best);
    }
    if (lift.length) slot.at[ax] = +(slot.at[ax] + dir * Math.max(...lift)).toFixed(4);
    const made = shape(raw, slot);
    home.add.push(made);
    slot.box = [[0, 1, 2].map((k) => +Math.min(...made.pos.map((v) => v[k])).toFixed(4)), [0, 1, 2].map((k) => +Math.max(...made.pos.map((v) => v[k])).toFixed(4))];
  }
  const data = new Map();
  for (const { p, gone, add } of edits) {
    if (!add.length) continue;
    const map = new Map(), pos = [], nrm = [], uv = [], idx = [];
    for (let t = 0; t < p.idx.length; t += 3) {
      if (gone.has(p.idx[t])) continue;
      for (let j = 0; j < 3; j++) {
        const i = p.idx[t + j];
        if (!map.has(i)) { map.set(i, pos.length); pos.push(p.local[i]); nrm.push(p.nrm[i]); uv.push(p.uv[i]); }
        idx.push(map.get(i));
      }
    }
    const inv = invert(p.world);
    for (const a of add) {
      const base = pos.length;
      a.pos.forEach((v, i) => { pos.push(inv.point(v)); const n = inv.dir(a.nrm[i]), l = Math.hypot(...n) || 1; nrm.push(n.map((x) => x / l)); uv.push(a.uv[i]); });
      idx.push(...a.idx.map((i) => i + base));
    }
    const floats = (rows) => Buffer.from(new Float32Array(rows.flat()).buffer);
    const wide = pos.length > 65535;
    data.set(p.prim.attributes.POSITION, { buf: floats(pos), count: pos.length, min: [0, 1, 2].map((k) => Math.min(...pos.map((v) => Math.fround(v[k])))), max: [0, 1, 2].map((k) => Math.max(...pos.map((v) => Math.fround(v[k])))) });
    data.set(p.prim.attributes.NORMAL, { buf: floats(nrm), count: nrm.length });
    data.set(p.prim.attributes.TEXCOORD_0, { buf: floats(uv), count: uv.length });
    data.set(p.prim.indices, { buf: Buffer.from((wide ? new Uint32Array(idx) : new Uint16Array(idx)).buffer), count: idx.length, componentType: wide ? 5125 : 5123 });
  }
  const chunks = [], views = [];
  let offset = 0;
  json.accessors.forEach((acc, i) => {
    const old = json.bufferViews[acc.bufferView], d = data.get(i);
    const buf = d ? d.buf : Buffer.from(glb.bin.subarray((old.byteOffset ?? 0) + (acc.byteOffset ?? 0), (old.byteOffset ?? 0) + (acc.byteOffset ?? 0) + old.byteLength - (acc.byteOffset ?? 0)));
    if (d) { acc.count = d.count; delete acc.min; delete acc.max; if (d.min) { acc.min = d.min; acc.max = d.max; } if (d.componentType) acc.componentType = d.componentType; }
    delete acc.byteOffset;
    acc.bufferView = views.length;
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, ...(old.byteStride ? { byteStride: old.byteStride } : {}), ...(old.target ? { target: old.target } : {}) });
    const pad = (4 - (buf.length % 4)) % 4;
    chunks.push(buf, Buffer.alloc(pad)); offset += buf.length + pad;
  });
  json.bufferViews = views;
  const bin = Buffer.concat(chunks);
  json.buffers = [{ byteLength: bin.length }];
  json.asset.extras = { ...json.asset.extras, hardware: slots };
  writeGlb(workfile(id), json, bin, writeFileSync);
}

export const fitted = () => readdirSync(`${ROOT}kits/workfiles`, { recursive: true }).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4)).filter((id) => readGlb(workfile(id)).json.asset.extras?.hardware?.length);

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), swap = args.find((a) => a.startsWith('--swap='))?.slice(7).split('='), ids = args.filter((a) => !a.startsWith('--'));
  for (const id of ids.length ? ids : fitted()) {
    const slots = readGlb(workfile(id)).json.asset.extras?.hardware ?? [];
    if (!slots.length) continue;
    if (swap) { if (!slots.some((x) => x.piece === swap[0])) continue; for (const x of slots) if (x.piece === swap[0]) x.piece = swap[1]; }
    fit(id, slots);
    console.log(id, slots.map((x) => x.piece).join(' '));
  }
}
