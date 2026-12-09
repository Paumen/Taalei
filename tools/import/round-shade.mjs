import { readFileSync, writeFileSync } from 'node:fs';
import { parseGlb, readAccessor, writeGlb } from '../../catalog/tools/glb.mjs';
import { editablePrimitives, fixBounds, repack, welder, faceNormal } from './mesh-edit.mjs';

const CREASE = 65;
const FLAT = Math.cos((2 * Math.PI) / 180);
const cell = (u, v) => `${Math.floor(u * 16)},${Math.floor(v * 4)}`;
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };

export function round(glb, { tone = true, split = 0, band = null } = {}) {
  const SPLIT = Math.cos((split * Math.PI) / 180);
  smooth(glb, band);
  const replaced = new Map();
  const { json } = glb;
  for (const prim of editablePrimitives(json)) {
    const names = Object.keys(prim.attributes).sort().join();
    if (names !== 'NORMAL,POSITION,TEXCOORD_0') throw new Error(`attributes ${names}`);
    const P = Array.from(readAccessor(glb, prim.attributes.POSITION).data);
    const N = Array.from(readAccessor(glb, prim.attributes.NORMAL).data);
    const T = Array.from(readAccessor(glb, prim.attributes.TEXCOORD_0).data);
    let I = Array.from(readAccessor(glb, prim.indices).data);
    const { weld } = welder(P);
    const n = (v) => [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
    const p = (v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
    const curved = new Set();
    for (let t = 0; t < I.length; t += 3) {
      const f = unit(faceNormal(P, I[t], I[t + 1], I[t + 2]));
      for (let k = 0; k < 3; k++) { const v = I[t + k]; const m = n(v); if (m[0] * f[0] + m[1] * f[1] + m[2] * f[2] < FLAT) curved.add(v); }
    }
    if (tone) {
      const groups = new Map();
      for (const v of curved) {
        const key = `${weld(v)}|${n(v).map((x) => Math.round(x * 100)).join()}|${cell(T[v * 2], T[v * 2 + 1])}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(v);
      }
      for (const list of groups.values()) {
        if (list.length < 2) continue;
        const u = list.reduce((s, v) => s + T[v * 2], 0) / list.length, w = list.reduce((s, v) => s + T[v * 2 + 1], 0) / list.length;
        for (const v of list) { T[v * 2] = u; T[v * 2 + 1] = w; }
      }
    }
    if (split) {
      const mids = new Map();
      const wk = (a, b) => { const A = weld(a), B = weld(b); return A < B ? `${A},${B}` : `${B},${A}`; };
      for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) {
        const a = I[t + k], b = I[t + (k + 1) % 3];
        if (!curved.has(a) || !curved.has(b)) continue;
        const na = n(a), nb = n(b); const c = na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2];
        if (!split) continue;
        const e = unit([0, 1, 2].map((i) => P[b * 3 + i] - P[a * 3 + i]));
        const mn = unit([0, 1, 2].map((i) => na[i] + nb[i]));
        const ax = unit([e[1] * mn[2] - e[2] * mn[1], e[2] * mn[0] - e[0] * mn[2], e[0] * mn[1] - e[1] * mn[0]]);
        const flat = (q) => { const d = q[0] * ax[0] + q[1] * ax[1] + q[2] * ax[2]; return unit(q.map((x, i) => x - d * ax[i])); };
        const pa2 = flat(na), pb2 = flat(nb);
        if (pa2[0] * pb2[0] + pa2[1] * pb2[1] + pa2[2] * pb2[2] > SPLIT) continue;
        const key = wk(a, b); if (mids.has(key)) continue;
        const pa = p(a), pb = p(b);
        const th = Math.acos(Math.max(-1, Math.min(1, c)));
        const r = Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]) / (2 * Math.sin(th / 2));
        const ctr = [0, 1, 2].map((i) => (pa[i] - r * na[i] + pb[i] - r * nb[i]) / 2);
        const dir = unit([0, 1, 2].map((i) => na[i] + nb[i]));
        mids.set(key, { pos: ctr.map((x, i) => x + r * dir[i]), nrm: dir });
      }
      let extent = 0;
      for (const x of P) extent = Math.max(extent, Math.abs(x));
      const find = shells(I, weld, P.length / 3);
      const discs = new Map();
      for (let t = 0; t < I.length; t += 3) {
        const c = [I[t], I[t + 1], I[t + 2]];
        if (c.some((v) => curved.has(v))) continue;
        const raw = faceNormal(P, ...c); const w = Math.hypot(...raw); if (!w) continue;
        const f = raw.map((x) => x / w); const off = f[0] * P[c[0] * 3] + f[1] * P[c[0] * 3 + 1] + f[2] * P[c[0] * 3 + 2];
        const key = `${find(c[0])}|${f.map((x) => Math.round(x * 50)).join()}|${Math.round(off / (extent * 1e-3))}`;
        if (!discs.has(key)) discs.set(key, { tris: [], w: 0, c: [0, 0, 0] });
        const d = discs.get(key);
        d.tris.push(t); d.w += w;
        for (let k = 0; k < 3; k++) d.c[k] += w * (P[c[0] * 3 + k] + P[c[1] * 3 + k] + P[c[2] * 3 + k]) / 3;
      }
      for (const d of discs.values()) {
        const ctr = d.c.map((x) => x / d.w);
        const rad = (v) => Math.hypot(P[v * 3] - ctr[0], P[v * 3 + 1] - ctr[1], P[v * 3 + 2] - ctr[2]);
        const verts = new Map();
        for (const t of d.tris) for (let k = 0; k < 3; k++) verts.set(weld(I[t + k]), rad(I[t + k]));
        const rmax = Math.max(...verts.values());
        const outer = [];
        for (const t of d.tris) for (let k = 0; k < 3; k++) { const v = I[t + k]; if (rad(v) > rmax * 0.9) outer.push(v); }
        if (new Set(outer.map(weld)).size < 5) continue;
        const nf = unit(faceNormal(P, I[d.tris[0]], I[d.tris[0] + 1], I[d.tris[0] + 2]));
        const u0 = unit(p(outer[0]).map((x, i) => x - ctr[i])), u1 = [nf[1] * u0[2] - nf[2] * u0[1], nf[2] * u0[0] - nf[0] * u0[2], nf[0] * u0[1] - nf[1] * u0[0]];
        const angles = outer.map((v) => { const q = p(v).map((x, i) => x - ctr[i]); return Math.atan2(q[0] * u1[0] + q[1] * u1[1] + q[2] * u1[2], q[0] * u0[0] + q[1] * u0[1] + q[2] * u0[2]); }).sort((x, y) => x - y);
        const gap = Math.max(...angles.map((x, i) => (i ? x - angles[i - 1] : x + 2 * Math.PI - angles[angles.length - 1])));
        if (gap > Math.PI / 2) continue;
        for (const t of d.tris) for (let k = 0; k < 3; k++) {
          const a = I[t + k], b = I[t + (k + 1) % 3];
          const key = wk(a, b); if (mids.has(key)) continue;
          const ra = rad(a), rb = rad(b);
          if (Math.min(ra, rb) < rmax * 0.2 || Math.abs(ra - rb) > 0.15 * Math.max(ra, rb)) continue;
          const ua = unit(p(a).map((x, i) => x - ctr[i])), ub = unit(p(b).map((x, i) => x - ctr[i]));
          if (ua[0] * ub[0] + ua[1] * ub[1] + ua[2] * ub[2] > SPLIT) continue;
          const dir = unit(ua.map((x, i) => x + ub[i]));
          mids.set(key, { pos: ctr.map((x, i) => x + ((ra + rb) / 2) * dir[i]), nrm: n(a) });
        }
      }
      const made = new Map();
      const mid = (a, b) => {
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        if (made.has(key)) return made.get(key);
        const m = mids.get(wk(a, b));
        const smooth = curved.has(a) && curved.has(b);
        const v = P.length / 3;
        P.push(...m.pos);
        N.push(...(smooth ? unit(n(a).map((x, i) => x + n(b)[i])) : n(a)));
        T.push((T[a * 2] + T[b * 2]) / 2, (T[a * 2 + 1] + T[b * 2 + 1]) / 2);
        made.set(key, v);
        return v;
      };
      const out = [];
      for (let t = 0; t < I.length; t += 3) {
        const c = [I[t], I[t + 1], I[t + 2]];
        const s = [0, 1, 2].map((k) => mids.has(wk(c[k], c[(k + 1) % 3])));
        const count = s.filter(Boolean).length;
        if (!count) { out.push(...c); continue; }
        if (count === 3) {
          const [m0, m1, m2] = [0, 1, 2].map((k) => mid(c[k], c[(k + 1) % 3]));
          out.push(c[0], m0, m2, m0, c[1], m1, m2, m1, c[2], m0, m1, m2);
          continue;
        }
        if (count === 1) {
          const k = s.indexOf(true); const a = c[k], b = c[(k + 1) % 3], o = c[(k + 2) % 3];
          const m = mid(a, b); out.push(a, m, o, m, b, o); continue;
        }
        const k = s.indexOf(false); const a = c[(k + 1) % 3], b = c[(k + 2) % 3], o = c[k];
        const m1 = mid(a, b), m2 = mid(b, o);
        out.push(m1, b, m2, a, m1, m2, a, m2, o);
      }
      I = out;
    }
    let extent = 0;
    for (const x of P) extent = Math.max(extent, Math.abs(x));
    I = I.filter((_, i, all) => { const t = i - (i % 3); return Math.hypot(...faceNormal(P, all[t], all[t + 1], all[t + 2])) > (extent * 1e-5) ** 2; });
    const set = (index, data, Type) => { const a = json.accessors[index]; a.count = data.length / ({ VEC3: 3, VEC2: 2, SCALAR: 1 }[a.type]); a.componentType = Type === Float32Array ? 5126 : Type === Uint32Array ? 5125 : 5123; delete a.normalized; replaced.set(index, Buffer.from(Type.from(data).buffer)); };
    set(prim.attributes.POSITION, P, Float32Array);
    set(prim.attributes.NORMAL, N, Float32Array);
    set(prim.attributes.TEXCOORD_0, T, Float32Array);
    set(prim.indices, I, P.length / 3 > 65535 ? Uint32Array : Uint16Array);
  }
  repack(glb, replaced);
  fixBounds(glb);
}

function shells(I, weld, count) {
  const up = Array.from({ length: count }, (_, i) => i);
  const find = (x) => (up[x] === x ? x : (up[x] = find(up[x])));
  const byWeld = new Map();
  for (let v = 0; v < count; v++) { const w = weld(v); if (byWeld.has(w)) up[find(v)] = find(byWeld.get(w)); else byWeld.set(w, v); }
  for (let t = 0; t < I.length; t += 3) { up[find(I[t + 1])] = find(I[t]); up[find(I[t + 2])] = find(I[t]); }
  return find;
}

function isRound(faces) {
  let c = [0, 0, 0], W = 0;
  for (const f of faces) { for (let k = 0; k < 3; k++) c[k] += f.c[k] * f.w; W += f.w; }
  c = c.map((x) => x / W);
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const f of faces) { const d = f.c.map((x, k) => x - c[k]); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += d[i] * d[j] * f.w; }
  let a = [1, 1, 1];
  for (let it = 0; it < 50; it++) a = unit([0, 1, 2].map((i) => m[i][0] * a[0] + m[i][1] * a[1] + m[i][2] * a[2]));
  const bins = new Map(); let side = 0;
  for (const f of faces) {
    const d = f.n[0] * a[0] + f.n[1] * a[1] + f.n[2] * a[2];
    if (Math.abs(d) > 0.5) continue;
    const q = unit(f.n.map((x, k) => x - d * a[k]));
    const key = q.map((x) => Math.round(x * 12)).join();
    bins.set(key, (bins.get(key) ?? 0) + f.w); side += f.w;
  }
  const areas = [...bins.values()].filter((x) => x > side * 0.05).sort((x, y) => y - x);
  return areas.length >= 2 && areas[areas.length - 1] / areas[0] >= 0.35;
}

function conform(P, N, T, I) {
  let extent = 0;
  for (const v of P) extent = Math.max(extent, Math.abs(v));
  const eps = extent * 2e-5, size = extent / 32;
  const grid = new Map();
  const at = (x, y, z) => `${Math.floor(x / size)},${Math.floor(y / size)},${Math.floor(z / size)}`;
  const seen = new Set();
  for (let v = 0; v < P.length / 3; v++) {
    const key = [0, 1, 2].map((k) => Math.round(P[v * 3 + k] / eps)).join();
    if (seen.has(key)) continue;
    seen.add(key);
    const g = at(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    if (!grid.has(g)) grid.set(g, []);
    grid.get(g).push(v);
  }
  const on = (a, b) => {
    const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]];
    const d = pb.map((x, k) => x - pa[k]); const L2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
    if (!L2) return [];
    const lo = pa.map((x, k) => Math.floor((Math.min(x, pb[k]) - eps) / size)), hi = pa.map((x, k) => Math.floor((Math.max(x, pb[k]) + eps) / size));
    const hits = [];
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      for (const v of grid.get(`${x},${y},${z}`) ?? []) {
        const q = [P[v * 3] - pa[0], P[v * 3 + 1] - pa[1], P[v * 3 + 2] - pa[2]];
        const t = (q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) / L2;
        if (t * Math.sqrt(L2) < eps * 4 || (1 - t) * Math.sqrt(L2) < eps * 4) continue;
        const off = Math.hypot(q[0] - t * d[0], q[1] - t * d[1], q[2] - t * d[2]);
        if (off < eps) hits.push({ t, v });
      }
    }
    return hits.sort((x, y) => x.t - y.t);
  };
  const add = (a, b, t) => {
    const v = P.length / 3;
    for (let k = 0; k < 3; k++) P.push(P[a * 3 + k] + t * (P[b * 3 + k] - P[a * 3 + k]));
    N.push(...unit([0, 1, 2].map((k) => N[a * 3 + k] + t * (N[b * 3 + k] - N[a * 3 + k]))));
    T.push(T[a * 2] + t * (T[b * 2] - T[a * 2]), T[a * 2 + 1] + t * (T[b * 2 + 1] - T[a * 2 + 1]));
    return v;
  };
  const out = [];
  const queue = [];
  for (let t = 0; t < I.length; t += 3) queue.push([I[t], I[t + 1], I[t + 2], 0]);
  while (queue.length) {
    const c = queue.pop();
    const skip = Math.hypot(...faceNormal(P, c[0], c[1], c[2])) < eps * eps || c[3] > 16;
    let split = false;
    for (let k = 0; k < 3 && !skip; k++) {
      const a = c[k], b = c[(k + 1) % 3], o = c[(k + 2) % 3];
      const hits = on(a, b);
      if (!hits.length) continue;
      const m = add(a, b, hits[0].t);
      for (let i = 0; i < 3; i++) P[m * 3 + i] = P[hits[0].v * 3 + i];
      queue.push([a, m, o, c[3] + 1], [m, b, o, c[3] + 1]);
      split = true;
      break;
    }
    if (!split) out.push(c[0], c[1], c[2]);
  }
  return { P, N, T, I: out };
}

function smooth(glb, band) {
  const replaced = new Map();
  const { json } = glb;
  const limit = Math.cos(((band ? 80 : CREASE) * Math.PI) / 180);
  for (const prim of editablePrimitives(json)) {
    const { P, N, T, I } = conform(
      Array.from(readAccessor(glb, prim.attributes.POSITION).data),
      Array.from(readAccessor(glb, prim.attributes.NORMAL).data),
      Array.from(readAccessor(glb, prim.attributes.TEXCOORD_0).data),
      Array.from(readAccessor(glb, prim.indices).data));
    const { weld } = welder(P);
    const find = shells(I, weld, P.length / 3);
    const faces = [];
    const byShell = new Map();
    for (let t = 0; t < I.length; t += 3) {
      const raw = faceNormal(P, I[t], I[t + 1], I[t + 2]); const w = Math.hypot(...raw) / 2;
      const c = [0, 1, 2].map((k) => (P[I[t] * 3 + k] + P[I[t + 1] * 3 + k] + P[I[t + 2] * 3 + k]) / 3);
      const f = { n: unit(raw), w, c, s: find(I[t]), b: cell(T[I[t] * 2], T[I[t] * 2 + 1]) };
      faces.push(f);
      if (!byShell.has(f.s)) byShell.set(f.s, []);
      byShell.get(f.s).push(f);
    }
    const round = new Set([...byShell].filter(([, list]) => isRound(band ? list.filter((f) => f.b === band) : list)).map(([s]) => s));
    const around = new Map();
    const cellOf = (v) => cell(T[v * 2], T[v * 2 + 1]);
    faces.forEach((f, i) => { for (let k = 0; k < 3; k++) { const w = weld(I[i * 3 + k]); if (!around.has(w)) around.set(w, []); around.get(w).push({ f, c: cellOf(I[i * 3 + k]), u: I[i * 3 + k] }); } });
    const kept = (a, b) => Math.abs(N[a * 3] - N[b * 3]) + Math.abs(N[a * 3 + 1] - N[b * 3 + 1]) + Math.abs(N[a * 3 + 2] - N[b * 3 + 2]) < 1e-3;
    const pos = [], nrm = [], uv = [], idx = [], keys = new Map();
    for (let c = 0; c < I.length; c++) {
      const v = I[c], f = faces[Math.floor(c / 3)];
      let n = [N[v * 3], N[v * 3 + 1], N[v * 3 + 2]];
      if (band && cellOf(v) !== band) { if (f.w) n = f.n; }
      else if (round.has(f.s)) {
        const sum = [0, 0, 0];
        for (const { f: o, c: oc, u } of around.get(weld(v))) if (kept(v, u) && (!band || oc === band) || oc === cellOf(v) && o.s === f.s && o.n[0] * f.n[0] + o.n[1] * f.n[1] + o.n[2] * f.n[2] >= limit) for (let k = 0; k < 3; k++) sum[k] += o.n[k] * o.w;
        if (Math.hypot(...sum)) n = unit(sum);
      }
      const key = `${v}|${n.map((x) => Math.round(x * 1e4)).join()}`;
      if (!keys.has(key)) { keys.set(key, pos.length / 3); pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); nrm.push(...n); uv.push(T[v * 2], T[v * 2 + 1]); }
      idx.push(keys.get(key));
    }
    const set = (index, data, Type) => { const a = json.accessors[index]; a.count = data.length / ({ VEC3: 3, VEC2: 2, SCALAR: 1 }[a.type]); a.componentType = Type === Float32Array ? 5126 : Type === Uint32Array ? 5125 : 5123; delete a.normalized; replaced.set(index, Buffer.from(Type.from(data).buffer)); };
    set(prim.attributes.POSITION, pos, Float32Array);
    set(prim.attributes.NORMAL, nrm, Float32Array);
    set(prim.attributes.TEXCOORD_0, uv, Float32Array);
    set(prim.indices, idx, pos.length / 3 > 65535 ? Uint32Array : Uint16Array);
  }
  repack(glb, replaced);
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const args = process.argv.slice(2);
  const band = args.includes('--band') ? args.splice(args.indexOf('--band'), 2)[1] : null;
  const tone = !args.includes('--keep-tone');
  if (!tone) args.splice(args.indexOf('--keep-tone'), 1);
  const split = args[0] === '--split' ? +args.splice(0, 2)[1] : 0;
  if (!args.length) {
    console.log('round-shade.mjs [--band <col,row>] [--keep-tone] [--split <degrees>] <file.glb> [...]\n  round parts smooth below 65°, tone blended along them unless --keep-tone; --band smooths only faces in that colormap cell, below 80°, and flat-shades the rest; --split adds a side where neighbour normals turn more than <degrees> around the part');
    process.exit(1);
  }
  for (const file of args) {
    const glb = parseGlb(readFileSync(file), file);
    round(glb, { tone, split, band });
    writeGlb(file, glb.json, glb.bin, writeFileSync);
    console.log(file);
  }
}
