#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { read, write } from '../detail/glb-io.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const BANDS = JSON.parse(fs.readFileSync(path.join(ROOT, 'lint/materials.json'), 'utf8')).bands;
const NAME = Object.fromEntries(Object.entries(BANDS).filter(([, v]) => v).map(([k, v]) => [v, k]));

export const STD = {
  sides: 12,
  wheel: { d: [0.34, 0.40], width: [0.42, 0.6], chamfer: 0.1, rim: 0.62, hub: 0.26, recess: 0.07, maxPitch: 0.92 },
  light: { k: 0.45, min: 0.065, max: 0.11, head: 1.6, blink: 0.6, gap: 0.15, lift: 0.15, margin: 0.03, inner: 0.08, out: 0.012, bevel: 0.25 },
  col: {
    tread: ['slate', 0.5], side: ['slate', 0.62], rim: ['nickel', 0.22], wall: ['nickel', 0.6], hub: ['nickel', 0.45],
    head: ['ivory', 0.08], tail: ['sienna', 0.18], blink: ['amber', 0.25],
  },
};

const cellOf = (u, v) => `${Math.min(15, Math.floor(u * 16))},${Math.min(3, Math.floor(v * 4))}`;
const bandUV = ([band, t]) => {
  const [c, r] = BANDS[band].split(',').map(Number);
  return [(c + 0.5) / 16, (r + Math.min(0.98, Math.max(0.02, t))) / 4];
};

function partsOf(P, U, I) {
  const n = P.length / 3;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
  for (let t = 0; t < I.length; t += 3) { union(I[t], I[t + 1]); union(I[t + 1], I[t + 2]); }
  const seen = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P[i * 3] * 1e4)},${Math.round(P[i * 3 + 1] * 1e4)},${Math.round(P[i * 3 + 2] * 1e4)}|${cellOf(U[i * 2], U[i * 2 + 1])}`;
    if (seen.has(k)) union(i, seen.get(k)); else seen.set(k, i);
  }
  const groups = new Map();
  for (let t = 0; t < I.length; t += 3) {
    const r = find(I[t]);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(t / 3);
  }
  return [...groups.values()].map((tris) => describe(P, U, I, tris));
}

function describe(P, U, I, tris) {
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  const bands = {};
  let area = 0;
  for (const t of tris) {
    const [a, b, c] = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], P[v * 3 + k]); max[k] = Math.max(max[k], P[v * 3 + k]); }
    const ar = triArea(P, a, b, c);
    area += ar;
    const band = NAME[cellOf((U[a * 2] + U[b * 2] + U[c * 2]) / 3, (U[a * 2 + 1] + U[b * 2 + 1] + U[c * 2 + 1]) / 3)] ?? 'other';
    bands[band] = (bands[band] ?? 0) + ar;
  }
  const band = Object.entries(bands).sort((x, y) => y[1] - x[1])[0][0];
  return { tris, min, max, size: max.map((x, k) => x - min[k]), center: max.map((x, k) => (x + min[k]) / 2), area, band };
}

function triArea(P, a, b, c) {
  const e1 = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), e2 = [0, 1, 2].map((k) => P[c * 3 + k] - P[a * 3 + k]);
  return Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2;
}

const inside = (p, q, pad) => [0, 1, 2].every((k) => p.min[k] >= q.min[k] - pad && p.max[k] <= q.max[k] + pad);

function findWheels(ps, box) {
  const W = box.size[0];
  const round = ps
    .filter((p) => p.min[1] < box.min[1] + 0.02 && Math.abs(p.size[1] - p.size[2]) < 0.12 * p.size[1] && p.size[0] < p.size[1] * 1.2 && p.size[1] < 0.6 * W + 0.3 && p.tris.length >= 12)
    .sort((a, b) => b.size[1] - a.size[1]);
  const wheels = [];
  for (const r of round) {
    const host = wheels.find((w) => inside(r, w.tyre, 0.03));
    if (host) host.extra.push(r); else wheels.push({ tyre: r, extra: [] });
  }
  const centred = (p, t) => Math.abs(p.center[1] - t.center[1]) < 0.12 * t.size[1] && Math.abs(p.center[2] - t.center[2]) < 0.12 * t.size[1];
  for (const p of ps) {
    if (round.includes(p)) continue;
    const host = wheels.find((w) => inside(p, w.tyre, 0.03) && centred(p, w.tyre));
    if (host) host.extra.push(p);
  }
  const out = [];
  for (const w of wheels) {
    const t = w.tyre;
    const sides = t.min[0] < -0.02 && t.max[0] > 0.02 ? [-1, 1] : [Math.sign(t.center[0])];
    for (const s of sides) out.push({ side: s, outer: s > 0 ? t.max[0] : t.min[0], z: t.center[2], d: t.size[1], width: sides.length === 1 ? t.size[0] : 0, parts: [t, ...w.extra] });
  }
  return out;
}

function liner(P, I, t, w) {
  const v = [0, 1, 2].map((k) => I[t * 3 + k]);
  const p = v.map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
  const e1 = p[1].map((x, k) => x - p[0][k]), e2 = p[2].map((x, k) => x - p[0][k]);
  const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const t0 = w.parts[0];
  const cy = (p[0][1] + p[1][1] + p[2][1]) / 3 - t0.center[1], cz = (p[0][2] + p[1][2] + p[2][2]) / 3 - t0.center[2];
  const r = Math.hypot(cy, cz);
  return r > 0.46 * t0.size[1] && (n[1] * cy + n[2] * cz) / (Math.hypot(...n) * r || 1) < -0.5;
}

function findLights(ps, box, end, override) {
  const W = box.size[0], L = box.size[2], H = box.size[1];
  const ok = end === 'F' ? ['ivory', 'amber'] : ['sienna', 'terracotta', 'amber'];
  const extra = end === 'F' ? ['sienna', 'terracotta'] : ['ivory'];
  const atEnd = (p) => (end === 'F' ? p.max[2] > box.max[2] - 0.15 * L : p.min[2] < box.min[2] + 0.15 * L);
  const near = (p) => atEnd(p) && Math.abs(p.center[0]) > 0.1 * W && p.center[1] < box.min[1] + 0.6 * H && Math.max(...p.size) < 0.35 * W;
  const cand = ps.filter((p) => near(p) && ok.includes(p.band));
  const side = ps.filter((p) => near(p) && extra.includes(p.band));
  let main = null;
  for (const p of cand) {
    const twin = cand.find((q) => q !== p && Math.abs(q.center[0] + p.center[0]) < 0.02 && Math.abs(q.center[1] - p.center[1]) < 0.02 && Math.abs(q.center[2] - p.center[2]) < 0.03);
    if (!twin) continue;
    const score = p.area * (p.band === ok[0] ? 2 : 1);
    if (!main || score > main.score) main = { p, score };
  }
  if (override) {
    const old = ps.filter((p) => atEnd(p) && Math.max(...p.size) < 0.35 * W && Math.abs(Math.abs(p.center[0]) - override.x) < 0.08 && Math.abs(p.center[1] - override.y) < 0.08);
    return { at: { x: override.x, y: override.y }, old };
  }
  if (!main) return { at: null, old: [] };
  const x = Math.abs(main.p.center[0]), y = main.p.center[1];
  const old = [...cand, ...side].filter((p) => Math.abs(Math.abs(p.center[0]) - x) < 0.15 * W && Math.abs(p.center[1] - y) < 0.12 * W);
  return { at: { x, y }, old };
}

function behind(P, I, keep, p, skip) {
  const own = new Set(p.tris);
  const mask = keep.map((k, t) => (k && !own.has(t) && !skip.has(t) ? 1 : 0));
  const z = p.center[2], dir = z > 0 ? 1 : -1;
  const hit = rayZ(P, I, mask, p.center[0], p.center[1], dir, z + dir * 0.002, true);
  return hit !== null && Math.abs(hit.z - z) < 0.006 ? hit.t : null;
}

const triUV = (U, I, t) => [0, 1].map((k) => (U[I[t * 3] * 2 + k] + U[I[t * 3 + 1] * 2 + k] + U[I[t * 3 + 2] * 2 + k]) / 3);

function rayZ(P, I, keep, x, y, dir, from = null, withTri = false) {
  let best = null, tri = -1;
  for (let t = 0; t < I.length / 3; t++) {
    if (!keep[t]) continue;
    const v = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]].map((i) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
    const d0 = [v[1][0] - v[0][0], v[1][1] - v[0][1]], d1 = [v[2][0] - v[0][0], v[2][1] - v[0][1]];
    const det = d0[0] * d1[1] - d0[1] * d1[0];
    if (Math.abs(det) < 1e-12) continue;
    const px = x - v[0][0], py = y - v[0][1];
    const a = (px * d1[1] - py * d1[0]) / det, b = (d0[0] * py - d0[1] * px) / det;
    if (a < -1e-6 || b < -1e-6 || a + b > 1 + 1e-6) continue;
    const z = v[0][2] + a * (v[1][2] - v[0][2]) + b * (v[2][2] - v[0][2]);
    if (from !== null && (dir > 0 ? z > from : z < from)) continue;
    if (best === null || (dir > 0 ? z > best : z < best)) { best = z; tri = t; }
  }
  return withTri ? (best === null ? null : { z: best, t: tri }) : best;
}

function neighbourUV(P, U, I, keep, part, partSet, skip) {
  const c = part.center;
  let best = null, bd = Infinity;
  for (let t = 0; t < I.length / 3; t++) {
    if (!keep[t] || partSet.has(t) || skip.has(t)) continue;
    const vs = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
    const m = [0, 1, 2].map((k) => (P[vs[0] * 3 + k] + P[vs[1] * 3 + k] + P[vs[2] * 3 + k]) / 3);
    const d = Math.hypot(m[0] - c[0], m[1] - c[1], (m[2] - c[2]) * 0.5);
    const band = NAME[cellOf(U[vs[0] * 2], U[vs[0] * 2 + 1])];
    if (!band || band === 'glass') continue;
    if (d < bd) { bd = d; best = [(U[vs[0] * 2] + U[vs[1] * 2] + U[vs[2] * 2]) / 3, (U[vs[0] * 2 + 1] + U[vs[1] * 2 + 1] + U[vs[2] * 2 + 1]) / 3]; }
  }
  return best;
}

class Builder {
  constructor() { this.P = []; this.N = []; this.U = []; this.I = []; }
  face(pts, hint, uv, normals) {
    const a = pts[0], b = pts[1], c = pts[2];
    const e1 = b.map((x, k) => x - a[k]), e2 = c.map((x, k) => x - a[k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const flip = n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0;
    const len = Math.hypot(...n) || 1;
    const fn = n.map((x) => (flip ? -x : x) / len);
    const base = this.P.length / 3;
    pts.forEach((p, i) => {
      this.P.push(...p);
      const nn = normals ? normals[i] : fn;
      const l = Math.hypot(...nn) || 1;
      this.N.push(nn[0] / l, nn[1] / l, nn[2] / l);
      this.U.push(...uv);
    });
    for (let i = 1; i + 1 < pts.length; i++) {
      if (flip) this.I.push(base, base + i + 1, base + i); else this.I.push(base, base + i, base + i + 1);
    }
  }
}

function wheel(B, w, D, ground) {
  const s = STD.wheel, n = STD.sides, R = D / 2;
  const apo = Math.cos(Math.PI / n);
  const cy = ground + R * apo, cz = w.z, sg = w.side;
  const xo = w.outer - w.side * 0.005 * D, tw = Math.min(s.width[1] * D, Math.max(s.width[0] * D, w.width)), c = s.chamfer * R;
  const xi = xo - sg * tw;
  const ang = (i) => Math.PI / 2 + (i + 0.5) * (2 * Math.PI / n);
  const pt = (x, r, i) => [x, cy + r * Math.sin(ang(i)), cz + r * Math.cos(ang(i))];
  const rad = (i, out = 0) => [out, Math.sin(ang(i)), Math.cos(ang(i))];
  const col = STD.col;
  const rings = [[xi, R - c], [xi - sg * -c, R], [xo - sg * c, R], [xo, R - c]];
  for (let i = 0; i < n; i++) {
    for (let r = 0; r < 3; r++) {
      const [x0, r0] = rings[r], [x1, r1] = rings[r + 1];
      const lean = r === 0 ? -sg * 0.6 : r === 2 ? sg * 0.6 : 0;
      const mid = rad(i + 0.5, lean);
      B.face([pt(x0, r0, i), pt(x0, r0, i + 1), pt(x1, r1, i + 1), pt(x1, r1, i)], mid, bandUV(col.tread),
        [rad(i, lean), rad(i + 1, lean), rad(i + 1, lean), rad(i, lean)]);
    }
  }
  const out = [sg, 0, 0], inn = [-sg, 0, 0];
  const rr = s.rim * R, hub = s.hub * R, xr = xo - sg * s.recess * R;
  for (let i = 0; i < n; i++) {
    B.face([pt(xo, R - c, i), pt(xo, R - c, i + 1), pt(xo, rr, i + 1), pt(xo, rr, i)], out, bandUV(col.side));
    B.face([pt(xo, rr, i), pt(xo, rr, i + 1), pt(xr, rr, i + 1), pt(xr, rr, i)], [0, -Math.sin(ang(i + 0.5)), -Math.cos(ang(i + 0.5))], bandUV(col.wall));
    B.face([pt(xr, rr, i), pt(xr, rr, i + 1), pt(xr, hub, i + 1), pt(xr, hub, i)], out, bandUV(col.rim));
    B.face([pt(xr, hub, i), pt(xr, hub, i + 1), pt(xo, hub, i + 1), pt(xo, hub, i)], rad(i + 0.5), bandUV(col.hub));
  }
  B.face(Array.from({ length: n }, (_, i) => pt(xo, hub, i)), out, bandUV(col.hub));
  B.face(Array.from({ length: n }, (_, i) => pt(xi, R - c, i)), inn, bandUV(col.side));
}

function lightBox(B, x0, x1, cy, hh, zBack, zFront, dir, colour) {
  const cx = (x0 + x1) / 2, w = (x1 - x0) / 2, h = hh, bv = STD.light.bevel * Math.min(w, h);
  const zb = zBack, zf = zFront, zm = zf - dir * bv;
  const back = [[cx - w, cy - h], [cx + w, cy - h], [cx + w, cy + h], [cx - w, cy + h]];
  const front = [[cx - w + bv, cy - h + bv], [cx + w - bv, cy - h + bv], [cx + w - bv, cy + h - bv], [cx - w + bv, cy + h - bv]];
  const uv = bandUV(colour);
  B.face(back.map(([x, y]) => [x, y, zb]), [0, 0, -dir], uv);
  B.face(front.map(([x, y]) => [x, y, zf]), [0, 0, dir], uv);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const mid = [(back[i][0] + back[j][0]) / 2 - cx, (back[i][1] + back[j][1]) / 2 - cy, 0];
    B.face([[...back[i], zb], [...back[j], zb], [...back[j], zm], [...back[i], zm]], mid, uv);
    B.face([[...back[i], zm], [...back[j], zm], [...front[j], zf], [...front[i], zf]], [mid[0], mid[1], dir * Math.hypot(mid[0], mid[1])], uv);
  }
}

function faceOf(P, I, keep, box, dir, ground, bumper) {
  const W = box.size[0], H = box.size[1], n = 120;
  const smp = [];
  for (let k = 0; k < n; k++) {
    const y = ground + (k + 0.5) / n * 0.85 * H;
    let best = null;
    for (const fx of [0.2, 0.3, 0.4]) {
      const z = rayZ(P, I, keep, fx * W, y, dir);
      if (z !== null && (best === null || dir * z > best)) best = dir * z;
    }
    smp.push({ y, s: best });
  }
  const segs = [];
  for (const q of smp) {
    const last = segs[segs.length - 1];
    if (q.s === null) { if (last) last.open = false; continue; }
    if (last && last.open !== false && Math.abs(q.s - last.s1) < 0.012 * W) { last.y1 = q.y; last.s1 = q.s; last.sum += q.s; last.n++; }
    else segs.push({ y0: q.y, y1: q.y, s1: q.s, sum: q.s, n: 1 });
  }
  const long = segs.filter((g) => g.y1 - g.y0 >= 0.025 * H).map((g) => ({ ...g, s: g.sum / g.n }));
  const topOf = (from, s0) => {
    let top = from;
    for (const q of smp) {
      if (q.y <= from) continue;
      if (q.s === null || q.s < s0 - 0.06 * W || q.y > ground + 0.7 * H) break;
      top = q.y;
    }
    return top;
  };
  if (bumper) {
    const above = smp.find((q) => q.s !== null && q.y > bumper.max[1] + 0.01 * H);
    if (above) return { bottom: Math.max(bumper.max[1], above.y - 0.01 * H), top: topOf(above.y, above.s), s: above.s, bumper: true };
  }
  for (let i = 0; i + 1 < long.length; i++) {
    const b = long[i], f = long[i + 1];
    if (b.y1 - b.y0 > 0.2 * H || f.y0 - b.y1 > 0.04 * H) continue;
    if (f.s < b.s - 0.006 * W && f.s > b.s - 0.25 * W && f.y0 < ground + 0.6 * H) return { bottom: b.y1, top: topOf(f.y0, f.s), s: f.s, bumper: true };
  }
  const low = long.filter((g) => g.y0 < ground + 0.6 * H).sort((a, c) => (c.y1 - c.y0) - (a.y1 - a.y0))[0];
  if (!low) return null;
  return { bottom: low.y0, top: topOf(low.y0, low.s), s: low.s, bumper: false };
}

function edgeX(P, I, keep, box, dir, y) {
  const W = box.size[0];
  const hits = [];
  for (let x = box.max[0]; x > 0.1 * W; x -= 0.005 * W) {
    const z = rayZ(P, I, keep, x, y, dir);
    if (z !== null) hits.push([x, dir * z]);
  }
  if (!hits.length) return null;
  const outer = hits.filter((h) => h[0] > 0.3 * W);
  const front = Math.max(...(outer.length ? outer : hits).map((h) => h[1]));
  return hits.find((h) => h[1] > front - 0.06 * W)[0];
}

export function processModel(file, outFile, opts = {}) {
  const { j, P, N, U, I } = read(file);
  const ps = partsOf(P, U, I);
  const box = describe(P, U, I, Array.from({ length: I.length / 3 }, (_, t) => t));
  const W = box.size[0];
  const keep = new Uint8Array(I.length / 3).fill(1);
  const report = { file: path.relative(ROOT, file) };

  const wheels = findWheels(ps, box);
  for (const w of wheels) for (const p of w.parts) for (const t of p.tris) if (!liner(P, I, t, w)) keep[t] = 0;
  const rest = ps.filter((p) => p.tris.every((t) => keep[t]));
  const ground = box.min[1];

  const recolour = new Map();
  const lights = {};
  for (const end of ['F', 'B']) {
    const found = findLights(rest, box, end, opts[end]);
    lights[end] = found;
    for (const p of found.old) {
      recolour.set(p, null);
    }
  }
  const U2 = Float32Array.from(U);
  const skip = new Set([...recolour.keys()].flatMap((p) => p.tris));
  for (const p of recolour.keys()) {
    const set = new Set(p.tris);
    const under = behind(P, I, keep, p, skip);
    const uv = under !== null ? triUV(U, I, under) : neighbourUV(P, U, I, keep, p, set, skip);
    if (!uv) continue;
    for (const t of p.tris) for (let k = 0; k < 3; k++) { const v = I[t * 3 + k]; U2[v * 2] = uv[0]; U2[v * 2 + 1] = uv[1]; }
  }

  const B = new Builder();
  const dOld = wheels.length ? Math.max(...wheels.map((w) => w.d)) : STD.wheel.d[0] * W;
  let D = Math.min(STD.wheel.d[1] * W, Math.max(STD.wheel.d[0] * W, dOld));
  for (const s of [-1, 1]) {
    const zs = wheels.filter((w) => w.side === s).map((w) => w.z).sort((a, b) => a - b);
    for (let i = 1; i < zs.length; i++) D = Math.min(D, STD.wheel.maxPitch * (zs[i] - zs[i - 1]));
  }
  for (const w of wheels) wheel(B, w, D, ground);

  const placed = {};
  const L = STD.light;
  for (const end of ['F', 'B']) {
    const dir = end === 'F' ? 1 : -1;
    const atEnd = (p) => (dir > 0 ? p.max[2] > box.max[2] - 0.04 * box.size[2] : p.min[2] < box.min[2] + 0.04 * box.size[2]);
    const bumper = rest.filter((p) => p.tris.every((t) => keep[t]) && atEnd(p) && p.size[0] >= 0.75 * W && p.size[1] <= 0.2 * box.size[1] && p.max[1] < ground + 0.35 * box.size[1])
      .sort((a, c) => dir * (c.max[2] - a.max[2]) || dir * (c.min[2] - a.min[2]))[0];
    const face = opts[end + 'face'] ? { ...opts[end + 'face'], bumper: false } : faceOf(P, I, keep, box, dir, ground, bumper);
    if (!face) { placed[end] = null; continue; }
    const hf = face.top - face.bottom;
    const h = Math.min(L.max * W, Math.max(L.min * W, L.k * hf));
    const bottom = face.bumper ? face.bottom + L.gap * h : face.bottom + L.lift * hf;
    const cy = bottom + h / 2;
    const edge = edgeX(P, I, keep, box, dir, cy);
    if (edge === null) { placed[end] = null; continue; }
    const outer = edge - L.margin * W;
    const xb0 = outer - L.blink * h, gap = L.gap * h;
    const xl1 = xb0 - gap, xl0 = Math.max(L.inner * W, xl1 - L.head * h);
    const boxes = [[xl0, xl1, end === 'F' ? STD.col.head : STD.col.tail], [xb0, outer, STD.col.blink]];
    for (const [x0, x1, colour] of boxes) {
      const pts = [[x0, cy - h / 2], [x1, cy - h / 2], [x1, cy + h / 2], [x0, cy + h / 2], [(x0 + x1) / 2, cy]];
      const hits = pts.map(([px, py]) => rayZ(P, I, keep, px, py, dir));
      if (hits[4] === null) continue;
      const mid = hits[4];
      const ok = hits.filter((z) => z !== null);
      const zIn = dir > 0 ? Math.max(Math.min(...ok), mid - 0.06 * W) : Math.min(Math.max(...ok), mid + 0.06 * W);
      for (const sx of [-1, 1]) {
        const a0 = sx > 0 ? x0 : -x1, a1 = sx > 0 ? x1 : -x0;
        lightBox(B, a0, a1, cy, h / 2, zIn - dir * 0.01 * W, mid + dir * L.out * W, dir, colour);
      }
    }
    placed[end] = { y: +cy.toFixed(3), h: +h.toFixed(3), hf: +hf.toFixed(3), bumper: face.bumper, edge: +edge.toFixed(3) };
  }

  const nP = [], nN = [], nU = [], nI = [];
  const remap = new Int32Array(P.length / 3).fill(-1);
  for (let t = 0; t < I.length / 3; t++) {
    if (!keep[t]) continue;
    for (let k = 0; k < 3; k++) {
      const v = I[t * 3 + k];
      if (remap[v] < 0) {
        remap[v] = nP.length / 3;
        nP.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]); nN.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]); nU.push(U2[v * 2], U2[v * 2 + 1]);
      }
      nI.push(remap[v]);
    }
  }
  const base = nP.length / 3;
  nP.push(...B.P); nN.push(...B.N); nU.push(...B.U); nI.push(...B.I.map((i) => i + base));
  write(outFile, j, nP, nN, nU, nI);
  Object.assign(report, {
    wheels: wheels.length, dOld: +(wheels[0]?.d ?? 0).toFixed(3), dNew: +D.toFixed(3),
    removedTris: keep.length - keep.reduce((a, b) => a + b, 0), recoloured: recolour.size,
    front: placed.F, back: placed.B, oldHead: lights.F.old.length, oldTail: lights.B.old.length,
  });
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const args = process.argv.slice(2);
  const oi = args.indexOf('--out');
  const out = oi >= 0 ? args.splice(oi, 2)[1] : null;
  const si = args.indexOf('--spec');
  const spec = si >= 0 ? JSON.parse(fs.readFileSync(args.splice(si, 2)[1], 'utf8')) : {};
  for (const id of args) {
    const src = path.join(ROOT, 'kits/workfiles', id + '.glb');
    const dst = out ? path.join(out, id + '.glb') : src;
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    console.log(JSON.stringify(processModel(src, dst, spec[id] ?? {})));
  }
}
