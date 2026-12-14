import { readGlb, meshSoups } from './glb.mjs';
import { toFace, EYE, MOUTH, OUTLINE, TALL } from './paint.mjs';

const SCALE = 0.5, OUT = 0.008, LIFT = 0.001, STEP = 0.0006, GRID = 2, WALL = 4;
const LAYER = { eye_white: 0, iris: 1, pupil: 2, highlight: 3, liner: 4, brow: 0 };
const UV = { eye_white: [0.3438, 0.5125], highlight: [0.3438, 0.5125], iris: [13.5 / 16, 0.9], pupil: [0.4063, 0.4875], liner: [0.4063, 0.4875], brow: [3.5 / 16, 0.23] };

function nearEyes(face, y) {
  const keep = [];
  for (let t = 0; t < face.pos.length; t += 9) {
    const ys = [face.pos[t + 1], face.pos[t + 4], face.pos[t + 7]];
    if (Math.max(...ys) > y - 0.06 && Math.min(...ys) < y + 0.08 && face.pos[t + 2] + face.pos[t + 5] + face.pos[t + 8] > 0) keep.push(...face.pos.subarray(t, t + 9));
  }
  return { pos: Float64Array.from(keep) };
}

function surfaceZ(face, x, y) {
  let best = -Infinity;
  const p = face.pos;
  for (let t = 0; t < p.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.subarray(t, t + 9);
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(d) < 1e-12) continue;
    const l1 = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d;
    const l2 = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    best = Math.max(best, l1 * az + l2 * bz + l3 * cz);
  }
  return best;
}

function clip(poly, axis, at, keepBelow) {
  const out = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], pin = (p[axis] <= at) === keepBelow, qin = (q[axis] <= at) === keepBelow;
    if (pin) out.push(p);
    if (pin !== qin) { const t = (at - p[axis]) / (q[axis] - p[axis]); out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
  });
  return out;
}

function gridCut(tri) {
  let polys = [tri];
  for (const axis of [0, 1]) {
    const lo = Math.min(...tri.map((p) => p[axis])), hi = Math.max(...tri.map((p) => p[axis]));
    for (let at = Math.ceil(lo / GRID) * GRID; at < hi; at += GRID) polys = polys.flatMap((poly) => [clip(poly, axis, at, true), clip(poly, axis, at, false)]).filter((poly) => poly.length >= 3);
  }
  return polys.flatMap((poly) => poly.slice(2).map((_, k) => [poly[0], poly[k + 1], poly[k + 2]]));
}

function fit(src, face, ref, eye, plain, names) {
  const all = meshSoups(readGlb(src));
  const white = all.find((s) => s.name === 'eye_white');
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < white.pos.length; i += 3) { x0 = Math.min(x0, white.pos[i]); x1 = Math.max(x1, white.pos[i]); y0 = Math.min(y0, white.pos[i + 1]); y1 = Math.max(y1, white.pos[i + 1]); }
  const ex = (x0 + x1) / 2, ey = (y0 + y1) / 2;
  const iris = all.find((s) => s.name === 'iris').pos.filter((_, i) => i % 3 === 0), ix = (Math.min(...iris) + Math.max(...iris)) / 2;
  const round = (name, x) => (['iris', 'pupil', 'highlight'].includes(name) ? ix + (x - ix) * TALL : x);
  const base = nearEyes(plain.face, plain.eye.y), from = plain.eye, cx = from.x + OUT;
  const toSvg = (x, y) => {
    const X = cx - (x - ex) * SCALE, Y = from.y + (y - ey) * SCALE, a = Math.atan2(X, surfaceZ(base, X, Y));
    const d = a <= from.a ? a / from.a * EYE.half : EYE.half + (a - from.a) / (Math.PI / 2 - from.a) * (OUTLINE - EYE.half);
    return [EYE.u + d, Y >= from.y ? EYE.v - (Y - from.y) / (from.x / EYE.half) : EYE.v + (from.y - Y) * (MOUTH.v - EYE.v) / (from.y - MOUTH.y)];
  };
  const map = toFace(eye), near = nearEyes(face, eye.y);
  const place = (side, u, v, k) => {
    const [a, y] = map([side > 0 ? u : 2 * EYE.u - u, v]);
    let lo = 0, hi = 0.2;
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2, z = surfaceZ(near, side * m, y); if (!(z > 0) || Math.atan2(m, z) > Math.abs(a)) hi = m; else lo = m; }
    return [side * lo, y, surfaceZ(near, side * lo, y) + LIFT + k * STEP];
  };
  const pos = [], uv = [], nrm = [];
  const emit = (tri, inside, side, name) => {
    const ux = tri[1][0] - tri[0][0], uy = tri[1][1] - tri[0][1], uz = tri[1][2] - tri[0][2], vx = tri[2][0] - tri[0][0], vy = tri[2][1] - tri[0][1], vz = tri[2][2] - tri[0][2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    if (Math.hypot(...n) < 1e-14) return;
    const flip = inside ? n[0] * (tri[0][0] - inside[0]) + n[1] * (tri[0][1] - inside[1]) < 0 : n[2] < 0;
    for (const v of flip ? [tri[0], tri[2], tri[1]] : tri) { pos.push(...v); uv.push(...UV[name]); nrm.push(side * ref.nrm[0], ref.nrm[1], ref.nrm[2]); }
  };
  for (const s of all.filter((m) => names.includes(m.name))) {
    const k = LAYER[s.name], caps = [];
    for (let t = 0; t < s.pos.length / 9; t++) if (s.nrm[t * 9 + 2] >= 0.5) caps.push([0, 1, 2].map((v) => toSvg(round(s.name, s.pos[t * 9 + v * 3]), s.pos[t * 9 + v * 3 + 1])));
    const key = (p) => p.map((v) => v.toFixed(5)).join();
    const edges = new Map();
    for (const tri of caps) tri.forEach((p, i) => { const q = tri[(i + 1) % 3], id = [key(p), key(q)].sort().join('|'); edges.set(id, edges.has(id) ? null : [p, q, tri[(i + 2) % 3]]); });
    for (const side of [1, -1]) {
      for (const tri of caps) for (const piece of gridCut(tri)) emit(piece.map(([u, v]) => place(side, u, v, k)), null, side, s.name);
      for (const edge of edges.values()) {
        if (!edge || !k) continue;
        const [p, q, r] = edge, n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / WALL)), inside = place(side, ...r, k);
        for (let j = 0; j < n; j++) {
          const a = [p[0] + (q[0] - p[0]) * j / n, p[1] + (q[1] - p[1]) * j / n], b = [p[0] + (q[0] - p[0]) * (j + 1) / n, p[1] + (q[1] - p[1]) * (j + 1) / n];
          const at = place(side, ...a, k), bt = place(side, ...b, k), ab = place(side, ...a, -0.5), bb = place(side, ...b, -0.5);
          emit([at, bt, bb], inside, side, s.name);
          emit([at, bb, ab], inside, side, s.name);
        }
      }
    }
  }
  const count = pos.length / 3;
  const joints = new Float64Array(count * 4), weights = new Float64Array(count * 4);
  for (let v = 0; v < count; v++) { joints[4 * v] = ref.joints[0]; weights[4 * v] = 1; }
  return { ...ref, pos: Float64Array.from(pos), uv: Float64Array.from(uv), nrm: Float64Array.from(nrm), joints, weights };
}

export const tracedEyes = (src, face, ref, eye, plain) => fit(src, face, ref, eye, plain, ['eye_white', 'iris', 'pupil', 'highlight', 'liner']);
export const tracedBrows = (src, face, ref, eye, plain) => fit(src, face, ref, eye, plain, ['brow']);
