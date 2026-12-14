import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShapeUtils, Vector2 } from '../../catalog/app/vendor/three.module.min.js';
import { colormap, islands, writeSkinnedPart } from './glb.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = join(ROOT, 'tools/chars/paints');
const BANDS = JSON.parse(readFileSync(join(ROOT, 'lint/materials.json'), 'utf8')).bands;
const CELLS = Object.entries(BANDS).filter(([name, cell]) => cell && !['glass', 'tan'].includes(name)).map(([, cell]) => cell.split(',').map(Number));

export const EYE = { u: 104, v: 146, half: 34 };
export const MOUTH = { v: 193, y: 0.432 };
const CHIN = { v: 220, y: 0.37 };
export const OUTLINE = 76;
const MAX_ANGLE = 1.9;
const LAYER = (k) => 0.001 + k * 0.0006;
const MIN_NZ = 0.15;
const isSkin = ([r, g, b]) => r > 195 && g > 165 && g < 200 && b > 115 && b < 150 && r - b > 60;
const SAME_FRONT = 0.0004;
const COPLANAR = 0.9995;
const MID = 104;
const STEP = 0.5;
const SIGMA = 1;
const TOL = 0.3;
const MIN_AREA = 2;
const SYMMETRIC = 0.6;
const BROW_V = 131;
const MOVE = { from: 15, to: 62, by: 17 / 57.7 };
export const TALL = 1.3;
const WARP_V = [[85, 85], [100, 100 - 10 * (TALL - 1)], [136, 146 - 10 * TALL], [161, 146 + 15 * TALL], [193, 193]];
const LOWER = { grow: 1.4, down: 0.006, gap: 0.004, chin: 0.006 };

const bend = (pts, x) => {
  if (x <= pts[0][0] || x >= pts.at(-1)[0]) return x;
  const i = pts.findIndex((p) => p[0] >= x), [a, b] = [pts[i - 1], pts[i]];
  return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
};
const angle = (eye, d) => (d <= EYE.half ? eye.a * d / EYE.half : eye.a + (Math.PI / 2 - eye.a) * (d - EYE.half) / (OUTLINE - EYE.half));

export const toFace = (eye) => ([u, w]) => {
  const s = eye.x / EYE.half, v = bend(WARP_V, w), a0 = angle(eye, MOVE.from), a1 = angle(eye, MOVE.to), by = MOVE.by * Math.tan(eye.a);
  const x = Math.sign(u - EYE.u) * bend([[0, 0], [a0, a0 - by], [a1, a1 - by], [Math.PI / 2, Math.PI / 2]], angle(eye, Math.abs(u - EYE.u)));
  if (v <= EYE.v) return [x, eye.y - (v - EYE.v) * s];
  if (v <= MOUTH.v) return [x, eye.y - (v - EYE.v) * (eye.y - MOUTH.y) / (MOUTH.v - EYE.v)];
  return [x, MOUTH.y - (v - MOUTH.v) * (MOUTH.y - CHIN.y) / (CHIN.v - MOUTH.v)];
};

const area = (ring) => ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;

function simplify(ring, tol) {
  const keep = new Uint8Array(ring.length);
  const walk = (a, b) => {
    let best = -1, at = -1;
    const [ax, ay] = ring[a], [bx, by] = ring[b % ring.length];
    const len = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - ring[i][1]) - (ax - ring[i][0]) * (by - ay)) / len;
      if (d > best) { best = d; at = i; }
    }
    if (best > tol) { keep[at] = 1; walk(a, at); walk(at, b); }
  };
  let far = 0;
  for (let i = 1; i < ring.length; i++) if (Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]) > Math.hypot(ring[far][0] - ring[0][0], ring[far][1] - ring[0][1])) far = i;
  keep[0] = keep[far] = 1;
  walk(0, far);
  walk(far, ring.length);
  return ring.filter((_, i) => keep[i]);
}

function inside([x, y], ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

function triangulate(rings) {
  const probe = (r) => r.find((p) => Math.abs(p[0] - MID) > 1e-6) ?? r[0];
  const depth = rings.map((r, i) => rings.filter((o, j) => j !== i && inside(probe(r), o)).length);
  const tris = [];
  rings.forEach((outer, i) => {
    if (depth[i] % 2) return;
    const holes = rings.filter((h, j) => depth[j] === depth[i] + 1 && inside(probe(h), outer));
    const v2 = (r) => r.map(([x, y]) => new Vector2(x, y));
    const all = [outer, ...holes].flat();
    for (const [a, b, c] of ShapeUtils.triangulateShape(v2(outer), holes.map(v2))) tris.push([all[a], all[b], all[c]]);
  });
  return tris;
}

function smooth(ring) {
  const out = [];
  let carry = 0;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    for (let t = carry; t < len; t += STEP) out.push([p[0] + (q[0] - p[0]) * (t / len), p[1] + (q[1] - p[1]) * (t / len)]);
    carry = (((carry - len) % STEP) + STEP) % STEP;
  });
  const n = out.length, reach = Math.ceil(SIGMA * 3 / STEP);
  const w = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-(((k - reach) * STEP) ** 2) / (2 * SIGMA ** 2)));
  const sum = w.reduce((x, y) => x + y, 0);
  const soft = out.map((_, i) => w.reduce((acc, wk, k) => { const o = out[(((i + k - reach) % n) + n) % n]; return [acc[0] + o[0] * wk / sum, acc[1] + o[1] * wk / sum]; }, [0, 0]));
  return n < 6 ? ring : simplify(soft, TOL);
}

export function readDesign(file) {
  const svg = readFileSync(file, 'utf8');
  return [...svg.matchAll(/<path d="([^"]+)" fill="(#[0-9a-f]{6})"[^>]*?(data-layer="liner")?\/>/g)].map(([, d, fill, liner]) => {
    const rings = d.split('Z').map((x) => x.trim()).filter(Boolean).map((x) => [...x.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]));
    return { rgb: [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16)), liner: !!liner, rings: rings.filter((r) => Math.abs(area(r)) > MIN_AREA).map(smooth).filter((r) => r.length >= 3) };
  });
}

const lab = ([r, g, b]) => {
  const lin = (c) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505), Y = f(0.2126 * R + 0.7152 * G + 0.0722 * B), Z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
};

export function snap(rgb, color) {
  const want = lab(rgb);
  let best = null;
  for (const [col, row] of CELLS) for (let k = 1; k < 20; k++) {
    const uv = [(col + 0.5) / 16, (row + k / 20) / 4];
    const got = lab(color(uv[0], uv[1]));
    const d = Math.hypot(want[0] - got[0], want[1] - got[1], want[2] - got[2]);
    if (!best || d < best.d) best = { d, uv };
  }
  return best.uv;
}

function clipHalf(poly, a, b) {
  const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
    if (sp >= 0) out.push(p);
    if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  });
  return out;
}

const clipTri = (poly, tri) => {
  const t = area(tri) > 0 ? tri : [tri[0], tri[2], tri[1]];
  for (let i = 0; i < 3 && poly.length; i++) poly = clipHalf(poly, t[i], t[(i + 1) % 3]);
  return poly;
};

function frontTris(face, color) {
  const out = [];
  for (let t = 0; t < face.pos.length / 9; t++) {
    if (!isSkin(color(face.uv[t * 6], face.uv[t * 6 + 1]))) continue;
    const Q = [0, 1, 2].map((k) => [...face.pos.subarray(t * 9 + k * 3, t * 9 + k * 3 + 3)]);
    const u = Q[1].map((x, i) => x - Q[0][i]), v = Q[2].map((x, i) => x - Q[0][i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n), c = [0, 2].map((i) => (Q[0][i] + Q[1][i] + Q[2][i]) / 3), r = Math.hypot(...c);
    if (!len || (n[0] * c[0] + n[2] * c[1]) / (len * r) < MIN_NZ) continue;
    const P = Q.map(([x, y, z]) => [Math.atan2(x, z), y, Math.hypot(x, z)]);
    if (P.some((p) => Math.abs(p[0]) > MAX_ANGLE)) continue;
    out.push({ t, P, Q, n: n.map((x) => x / len), min: [Math.min(P[0][0], P[1][0], P[2][0]), Math.min(P[0][1], P[1][1], P[2][1])], max: [Math.max(P[0][0], P[1][0], P[2][0]), Math.max(P[0][1], P[1][1], P[2][1])] });
  }
  return out;
}

const bary = (P, [x, y]) => {
  const [a, b, c] = P;
  const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
  const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d;
  const l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d;
  return [l1, l2, 1 - l1 - l2];
};

function topAt(front, p) {
  let best = null;
  for (const f of front) {
    if (p[0] < f.min[0] || p[0] > f.max[0] || p[1] < f.min[1] || p[1] > f.max[1]) continue;
    const l = bary(f.P, p);
    if (l.some((x) => x < -1e-7)) continue;
    const z = l[0] * f.P[0][2] + l[1] * f.P[1][2] + l[2] * f.P[2][2];
    if (!best || z > best.z) best = { z, f };
  }
  return best?.f;
}

function planes(front) {
  const parent = front.map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const edges = new Map();
  front.forEach((f, i) => f.P.forEach((a, k) => {
    const b = f.P[(k + 1) % 3];
    const key = [a, b].map((p) => p.map((x) => x.toFixed(5)).join(',')).sort().join('|');
    const j = edges.get(key);
    if (j == null) { edges.set(key, i); return; }
    const g = front[j];
    if (f.n[0] * g.n[0] + f.n[1] * g.n[1] + f.n[2] * g.n[2] > COPLANAR) parent[find(i)] = find(j);
  }));
  return front.map((_, i) => find(i));
}

function loops(polys) {
  const key = (p) => `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
  const at = new Map(), next = new Map();
  const seen = new Map();
  for (const poly of polys) poly.forEach((p, i) => {
    const a = key(p), b = key(poly[(i + 1) % poly.length]);
    if (a === b) return;
    at.set(a, p);
    seen.set(`${a}>${b}`, [a, b]);
  });
  for (const [k, [a, b]] of seen) if (!seen.has(`${b}>${a}`)) {
    if (next.has(a)) return null;
    next.set(a, b);
  }
  const out = [];
  while (next.size) {
    const [first] = next.keys();
    const ring = [];
    let cur = first;
    while (next.has(cur)) { ring.push(at.get(cur)); const n = next.get(cur); next.delete(cur); cur = n; }
    if (cur !== first) return null;
    const clean = ring.filter((p, i) => {
      const a = ring[(i + ring.length - 1) % ring.length], b = ring[(i + 1) % ring.length];
      return Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) > 1e-11;
    });
    if (clean.length >= 3) out.push(clean);
  }
  return out;
}

function fill(rings) {
  const outer = rings.filter((r) => area(r) > 0), holes = rings.filter((r) => area(r) < 0);
  const tris = [];
  for (const o of outer) {
    const mine = holes.filter((h) => inside(h[0], o) && !outer.some((q) => q !== o && area(q) < area(o) && inside(h[0], q) && inside(q[0], o)));
    const all = [o, ...mine].flat();
    const v2 = (r) => r.map(([x, y]) => new Vector2(x, y));
    for (const [a, b, c] of ShapeUtils.triangulateShape(v2(o), mine.map(v2))) tris.push([all[a], all[b], all[c]]);
  }
  return tris;
}

function enlarge(front, eye, layers, map) {
  const tris = layers.flatMap((l) => l.tris);
  const parent = tris.map((_, i) => i);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const seen = new Map();
  tris.forEach((t, i) => t.forEach((p) => {
    const key = `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
    if (seen.has(key)) parent[find(i)] = find(seen.get(key)); else seen.set(key, i);
  }));
  const box = new Map();
  tris.forEach((t, i) => t.forEach(([u, v]) => {
    const r = find(i), b = box.get(r) ?? [Infinity, -Infinity, Infinity];
    box.set(r, [Math.min(b[0], u), Math.max(b[1], u), Math.min(b[2], v)]);
  }));
  const R = eye.x / Math.sin(eye.a);
  const roof = eye.y - LOWER.gap;
  const group = tris.filter((_, i) => {
    const [u0, u1, v0] = box.get(find(i));
    const top = map([EYE.u, v0])[1];
    return top < roof && top > MOUTH.y && (u0 > EYE.u || u1 < EYE.u);
  });
  const out = new Map();
  if (!group.length) return out;
  const w = group.flat().map((p) => { const [a, y] = map(p); return [a * R, y]; });
  const lo = [Math.min(...w.map((q) => q[0])), Math.min(...w.map((q) => q[1]))], hi = [Math.max(...w.map((q) => q[0])), Math.max(...w.map((q) => q[1]))];
  const chin = Math.min(...front.filter((f) => f.P.some((q) => Math.abs(q[0]) < 0.2)).flatMap((f) => f.P.map((q) => q[1]))) + LOWER.chin;
  const g = Math.min(LOWER.grow, (roof - chin) / (hi[1] - lo[1]));
  const c = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2];
  const half = (hi[1] - lo[1]) * g / 2;
  const cy = Math.min(roof - half, Math.max(chin + half, c[1] - LOWER.down));
  const move = ([a, y]) => [(c[0] + (a * R - c[0]) * g) / R, cy + (y - c[1]) * g];
  for (const t of group) out.set(t, move);
  return out;
}

function project(face, eye, layers, color, lower) {
  const front = frontTris(face, color);
  const plane = planes(front);
  const map = toFace(eye);
  const pos = [], nrm = [], uv = [], joints = [], weights = [];
  const containing = (ids, p) => {
    let best = null;
    for (const i of ids) {
      const l = bary(front[i].P, p);
      const worst = Math.min(...l);
      if (!best || worst > best.worst) best = { f: front[i], worst };
    }
    return best.f;
  };
  const moved = lower ? enlarge(front, eye, layers, map) : new Map();
  layers.forEach((layer, k) => {
    const cell = snap(layer.rgb, color);
    const groups = new Map();
    for (const tri of layer.tris) {
      const move = moved.get(tri) ?? ((p) => p);
      const cuts = [[0, EYE.v], [0, MOUTH.v], ...WARP_V.map(([v]) => [0, v]), ...[-MOVE.to, -EYE.half, -MOVE.from, 0, MOVE.from, EYE.half, MOVE.to].map((d) => [EYE.u + d, 0])];
      const pieces = cuts.reduce((list, [cu, cv]) => list.flatMap((poly) => (cv ? [clipHalf(poly, [0, cv], [1, cv]), clipHalf(poly, [1, cv], [0, cv])] : [clipHalf(poly, [cu, 0], [cu, 1]), clipHalf(poly, [cu, 1], [cu, 0])])).filter((p) => p.length >= 3), [tri]);
      for (const piece of pieces) {
        const m = piece.map(map).map(move);
        const lo = [Math.min(...m.map((p) => p[0])), Math.min(...m.map((p) => p[1]))], hi = [Math.max(...m.map((p) => p[0])), Math.max(...m.map((p) => p[1]))];
        front.forEach((f, i) => {
          if (f.max[0] < lo[0] || f.min[0] > hi[0] || f.max[1] < lo[1] || f.min[1] > hi[1]) return;
          const poly = clipTri(m, f.P.map((p) => [p[0], p[1]]));
          if (poly.length < 3 || Math.abs(area(poly)) < 1e-9) return;
          const c = poly.reduce((s, p) => [s[0] + p[0] / poly.length, s[1] + p[1] / poly.length], [0, 0]);
          if (topAt(front, c) !== f) return;
          if (!groups.has(plane[i])) groups.set(plane[i], { ids: new Set(), polys: [] });
          const g = groups.get(plane[i]);
          g.ids.add(i);
          g.polys.push(area(poly) > 0 ? poly : [...poly].reverse());
        });
      }
    }
    for (const { ids, polys } of groups.values()) {
      const rings = loops(polys);
      const tris = rings ? fill(rings) : polys.flatMap((q) => q.slice(1, -1).map((_, i) => [q[0], q[i + 1], q[i + 2]]));
      for (const t of tris) {
        const ccw = area(t) > 0 ? t : [t[0], t[2], t[1]];
        for (const p of ccw) {
          const f = containing(ids, p);
          const l = bary(f.P, p);
          const q = [0, 1, 2].map((a) => l[0] * f.Q[0][a] + l[1] * f.Q[1][a] + l[2] * f.Q[2][a]);
          const vn = [0, 1, 2].map((a) => l.reduce((s, w, i) => s + w * face.nrm[(f.t * 3 + i) * 3 + a], 0));
          const len = Math.hypot(...vn) || 1;
          const n = vn.map((x) => x / len), off = LAYER(k);
          pos.push(q[0] + n[0] * off, q[1] + n[1] * off, q[2] + n[2] * off);
          nrm.push(...n);
          uv.push(...cell);
          joints.push(...face.joints.subarray(f.t * 12, f.t * 12 + 4));
          weights.push(...face.weights.subarray(f.t * 12, f.t * 12 + 4));
        }
      }
    }
  });
  const key = new Map(), index = [], keep = [];
  for (let v = 0; v < pos.length / 3; v++) {
    const k = [...pos.slice(v * 3, v * 3 + 3), ...nrm.slice(v * 3, v * 3 + 3)].map((x) => x.toFixed(6)).concat(uv.slice(v * 2, v * 2 + 2), joints.slice(v * 4, v * 4 + 4)).join(',');
    if (!key.has(k)) { key.set(k, keep.length); keep.push(v); }
    index.push(key.get(k));
  }
  const pick = (arr, n) => Float64Array.from(keep.flatMap((v) => arr.slice(v * n, v * n + n)));
  return { ...face, pos: pick(pos, 3), nrm: pick(nrm, 3), uv: pick(uv, 2), joints: pick(joints, 4), weights: pick(weights, 4), index };
}

const frontDepth = (face, color) => {
  const front = frontTris(face, color);
  const out = [];
  for (let i = 0; i <= 30; i++) for (let j = 0; j <= 30; j++) {
    const p = [-1.5 + i * 0.1, 0.35 + j * 0.0115];
    const f = topAt(front, p);
    const l = f && bary(f.P, p);
    out.push(f ? l[0] * f.P[0][2] + l[1] * f.P[1][2] + l[2] * f.P[2][2] : null);
  }
  return out;
};
const sameFront = (a, b) => a.length === b.length && a.every((z, i) => (z == null) === (b[i] == null) && (z == null || Math.abs(z - b[i]) < SAME_FRONT));

export const eyeAt = (eyes) => {
  const right = islands(eyes).filter((i) => i.min[0] > 0).sort((a, b) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) - (a.max[0] - a.min[0]) * (a.max[1] - a.min[1]))[0];
  const [x, y, z] = [0, 1, 2].map((k) => (right.min[k] + right.max[k]) / 2);
  return { x, y, a: Math.atan2(x, z) };
};

const flip = (ring) => ring.map(([u, v]) => [2 * MID - u, v]).reverse();
const filled = (rings, p) => rings.filter((r) => inside(p, r)).length % 2 === 1;

function mirrored(rings) {
  const pts = rings.flat(), lo = [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))], hi = [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
  let both = 0, either = 0;
  for (let u = Math.min(lo[0], 2 * MID - hi[0]); u <= Math.max(hi[0], 2 * MID - lo[0]); u += 1) for (let v = lo[1]; v <= hi[1]; v += 1) {
    const a = filled(rings, [u, v]), b = filled(rings, [2 * MID - u, v]);
    both += a && b;
    either += a || b;
  }
  if (!either || both / either < SYMMETRIC) return rings;
  const right = rings.map((r) => clipHalf(r, [MID, 1], [MID, 0])).filter((r) => r.length >= 3 && Math.abs(area(r)) > 0.05);
  return [...right, ...right.map(flip)];
}

const layer = (rgb, rings) => ({ rgb, tris: triangulate(mirrored(rings)) });
const centreV = (r) => r.reduce((s, p) => s + p[1], 0) / r.length;

function designs() {
  const out = [];
  for (const file of readdirSync(SRC).filter((f) => f.endsWith('.svg')).sort()) {
    const name = file.replace(/\.svg$/, '');
    const paths = readDesign(join(SRC, file));
    out.push({ id: `paint-${name}`, slot: 'paint', file, layers: paths.filter((p) => !p.liner).map((p) => layer(p.rgb, p.rings)) });
    for (const p of paths.filter((q) => q.liner)) {
      const brows = p.rings.filter((r) => centreV(r) < BROW_V), eyes = p.rings.filter((r) => centreV(r) >= BROW_V);
      if (eyes.length) out.push({ id: `liner-${name}-eyes`, slot: 'liner', file, layers: [layer(p.rgb, eyes)] });
      if (brows.length) out.push({ id: `liner-${name}-brows`, slot: 'liner', file, layers: [layer(p.rgb, brows)] });
    }
  }
  return out;
}

export function buildPaints(faces, plainFace, out) {
  const color = colormap(join(ROOT, 'kits/colormap.png'));
  const order = [...faces.keys()].sort((a, b) => (b === plainFace) - (a === plainFace));
  const shapes = [];
  for (const id of order) {
    const depth = frontDepth(faces.get(id).soup, color);
    const eye = eyeAt(faces.get(id).eyes);
    const hit = shapes.find((s) => sameFront(s.depth, depth) && Math.hypot(s.eye.x - eye.x, s.eye.y - eye.y) < SAME_FRONT);
    if (hit) hit.ids.push(id);
    else shapes.push({ rep: id, ids: [id], depth, eye });
  }
  const entries = [];
  for (const { id, slot, file, layers } of designs()) {
    const fits = {};
    let tris = 0;
    const colours = new Set();
    for (const { ids, rep, eye } of shapes) {
      const { glb, soup } = faces.get(rep);
      const paint = project(soup, eye, layers, color, slot === 'paint');
      const name = rep === plainFace ? id : `${id}.${rep}`;
      writeSkinnedPart(join(out, `${name}.glb`), glb, paint, name, { taalei: { part: slot, from: `tools/chars/paints/${file}`, face: rep } });
      for (const f of ids) fits[f] = name;
      if (rep === plainFace) tris = paint.index.length / 3;
      for (let t = 0; t < paint.uv.length; t += 2) colours.add('#' + color(paint.uv[t], paint.uv[t + 1]).map((x) => x.toString(16).padStart(2, '0')).join(''));
    }
    entries.push({ id, slot, style: 'paint', from: `tools/chars/paints/${file}`, users: [], tris, colours: [...colours], fits });
  }
  return { entries, shapes: shapes.length };
}
