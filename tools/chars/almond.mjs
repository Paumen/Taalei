const W = 0.032, HU = 0.021, HD = 0.014, PEAK = -0.1, DIP = 0.1, INNER_Y = -0.003, OUTER_Y = 0.001;
const R = 0.0158, LASH = 0.0062, LOWER = 0.0024;
const CX = 0.067, CY = 0.479, LIFT = 0.003, STEP = 0.0006;
const UV = { white: [0.3438, 0.5125], iris: [14.5 / 16, 0.758], ring: [13.5 / 16, 0.985], lid: [12.5 / 16, 0.875], dark: [0.4063, 0.4875] };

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

function clip(poly, hull) {
  let out = poly;
  for (let i = 0; i < hull.length && out.length; i++) {
    const [ax, ay] = hull[i], [bx, by] = hull[(i + 1) % hull.length];
    const side = ([x, y]) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    const next = [];
    out.forEach((p, k) => {
      const q = out[(k + 1) % out.length], sp = side(p), sq = side(q);
      if (sp >= 0) next.push(p);
      if (sp * sq < 0) { const t = sp / (sp - sq); next.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
    });
    out = next;
  }
  return out;
}

const skew = (u, s) => (u < s ? (u - s) / (1 + s) : (u - s) / (1 - s));
const base = (u) => INNER_Y + (OUTER_Y - INNER_Y) * (u + 1) / 2;
const upper = (u) => base(u) + HU * Math.max(0, 1 - skew(u, PEAK) ** 2) ** 0.5;
const lower = (u) => base(u) - HD * Math.max(0, 1 - skew(u, DIP) ** 2) ** 0.8;
const circle = ([cx, cy], r, n) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(2 * Math.PI * i / n), cy + r * Math.sin(2 * Math.PI * i / n)]);

function eyeTris(side) {
  const N = 16;
  const top = Array.from({ length: N + 1 }, (_, i) => { const u = 1 - 2 * i / N; return [W * u, upper(u)]; });
  const bottom = Array.from({ length: N - 1 }, (_, i) => { const u = -1 + 2 * (i + 1) / N; return [W * u, lower(u)]; });
  const hull = [...top, ...bottom];
  const tris = [];
  const fill = (poly, layer, col) => {
    if (poly.length < 3) return;
    const c = poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]);
    poly.forEach((p, i) => tris.push([[c, p, poly[(i + 1) % poly.length]], layer, col]));
  };
  const strip = (a, b, layer, col) => { for (let i = 0; i < a.length - 1; i++) { tris.push([[a[i], a[i + 1], b[i + 1]], layer, col]); tris.push([[a[i], b[i + 1], b[i]], layer, col]); } };
  fill(hull, 0, 'white');
  const ic = [0.001, 0.0015];
  fill(clip(circle(ic, R, 18), hull), 1, 'ring');
  fill(clip(circle(ic, R * 0.8, 16), hull), 2, 'iris');
  fill(clip(circle(ic, R * 0.5, 12), hull), 3, 'dark');
  fill(clip(circle([ic[0] + 0.32 * R * side, ic[1] + 0.38 * R], R * 0.25, 10), hull), 4, 'white');
  const M = 16, lashIn = [], lashOut = [];
  for (let i = 0; i <= M; i++) {
    const u = -1 + 2 * i / M, x = W * u, t = i / M;
    const k = LASH * Math.min(1, 0.25 + 3 * t) * (1 + 0.35 * t);
    lashIn.push([x, upper(u) - 0.0018 * Math.min(1, 4 * t)]);
    lashOut.push([x, upper(u) + k]);
  }
  strip(lashIn, lashOut, 5, 'dark');
  const end = lashIn[M], endTop = lashOut[M];
  const wing = [W + 0.011, OUTER_Y + 0.007];
  tris.push([[end, endTop, wing], 5, 'dark']);
  tris.push([[end, wing, [W - 0.004, lower(1 - 0.004 / W * 2) + 0.0006]], 5, 'dark']);
  const L = 16, lidIn = [], lidOut = [];
  for (let i = 0; i <= L; i++) {
    const u = -1 + 2 * i / L, t = i / L;
    lidIn.push([W * u, lower(u) + 0.0006]);
    lidOut.push([W * u, lower(u) - LOWER * Math.min(1, 0.3 + 2.5 * t) * (1 - 0.6 * t)]);
  }
  strip(lidIn, lidOut, 5, 'dark');
  return tris;
}

export function almondEyes(face, eyes) {
  const pos = [], uv = [], nrm = [];
  const split = ([a, b, c]) => { const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; const ab = m(a, b), bc = m(b, c), ca = m(c, a); return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]; };
  for (const side of [1, -1]) for (const [tri, layer, col] of eyeTris(side)) for (const pts of split(tri)) {
    const [a, b, c] = pts.map(([x, y]) => { const X = side * (CX + x), Y = CY + y; return [X, Y, surfaceZ(face, X, Y) + LIFT + layer * STEP]; });
    const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    const nz = u[0] * w[1] - u[1] * w[0];
    if (Math.abs(nz) < 1e-14) continue;
    for (const v of nz < 0 ? [a, c, b] : [a, b, c]) { pos.push(...v); uv.push(...UV[col]); nrm.push(side * eyes.nrm[0], eyes.nrm[1], eyes.nrm[2]); }
  }
  const count = pos.length / 3;
  const joints = new Float64Array(count * 4), weights = new Float64Array(count * 4);
  for (let v = 0; v < count; v++) { joints[4 * v] = eyes.joints[0]; weights[4 * v] = 1; }
  return { ...eyes, pos: Float64Array.from(pos), uv: Float64Array.from(uv), nrm: Float64Array.from(nrm), joints, weights };
}
