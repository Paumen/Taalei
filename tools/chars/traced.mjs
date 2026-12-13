import { readGlb, meshSoups } from './glb.mjs';

const SCALE = 0.5, CX = 0.066, CY = 0.478, LIFT = 0.0025, STEP = 0.0006, EDGE = 0.012;
const LAYER = { eye_white: 0, iris: 1, pupil: 2, highlight: 3, liner: 4, brow: 0 };
const UV = { eye_white: [0.3438, 0.5125], highlight: [0.3438, 0.5125], iris: [13.5 / 16, 0.9], pupil: [0.4063, 0.4875], liner: [0.4063, 0.4875], brow: [3.5 / 16, 0.23] };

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

function split(tri, out) {
  const len = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  const [a, b, c] = tri;
  const edges = [[len(a, b), 0], [len(b, c), 1], [len(c, a), 2]].sort((x, y) => y[0] - x[0]);
  if (edges[0][0] <= EDGE) { out.push(tri); return; }
  const k = edges[0][1];
  const [p, q, r] = [tri[k], tri[(k + 1) % 3], tri[(k + 2) % 3]];
  const m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  split([p, m, r], out);
  split([m, q, r], out);
}

function fit(src, face, ref, names) {
  const soups = meshSoups(readGlb(src)).filter((s) => names.includes(s.name));
  const white = meshSoups(readGlb(src)).find((s) => s.name === 'eye_white');
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < white.pos.length; i += 3) { x0 = Math.min(x0, white.pos[i]); x1 = Math.max(x1, white.pos[i]); y0 = Math.min(y0, white.pos[i + 1]); y1 = Math.max(y1, white.pos[i + 1]); }
  const ex = (x0 + x1) / 2, ey = (y0 + y1) / 2;
  const pos = [], uv = [], nrm = [];
  for (const s of soups) for (let t = 0; t < s.pos.length / 9; t++) {
    if (s.nrm[t * 9 + 2] < 0.5) continue;
    const tri = [0, 1, 2].map((v) => [(s.pos[t * 9 + v * 3] - ex) * SCALE, (s.pos[t * 9 + v * 3 + 1] - ey) * SCALE]);
    const pieces = [];
    split(tri, pieces);
    for (const side of [1, -1]) for (const piece of pieces) {
      const w = piece.map(([x, y]) => { const X = side * (CX - x), Y = CY + y; return [X, Y, surfaceZ(face, X, Y) + LIFT + LAYER[s.name] * STEP]; });
      const nz = (w[1][0] - w[0][0]) * (w[2][1] - w[0][1]) - (w[1][1] - w[0][1]) * (w[2][0] - w[0][0]);
      if (Math.abs(nz) < 1e-14) continue;
      for (const v of nz < 0 ? [w[0], w[2], w[1]] : w) { pos.push(...v); uv.push(...UV[s.name]); nrm.push(side * ref.nrm[0], ref.nrm[1], ref.nrm[2]); }
    }
  }
  const count = pos.length / 3;
  const joints = new Float64Array(count * 4), weights = new Float64Array(count * 4);
  for (let v = 0; v < count; v++) { joints[4 * v] = ref.joints[0]; weights[4 * v] = 1; }
  return { ...ref, pos: Float64Array.from(pos), uv: Float64Array.from(uv), nrm: Float64Array.from(nrm), joints, weights };
}

export const tracedEyes = (src, face, ref) => fit(src, face, ref, ['eye_white', 'iris', 'pupil', 'highlight', 'liner']);
export const tracedBrows = (src, face, ref) => fit(src, face, ref, ['brow']);
