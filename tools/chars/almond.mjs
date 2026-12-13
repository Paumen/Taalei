const W = 0.026, HU = 0.017, HD = 0.012, TILT = 4 * Math.PI / 180;
const CX = 0.058, CY = 0.483, LIFT = 0.0025, STEP = 0.0006;
const UV = { white: [0.3438, 0.5125], iris: [2.5 / 16, 0.24], dark: [0.4063, 0.4875] };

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

export function almondEyes(face, eyes) {
  const tilt = ([x, y]) => [x, y + Math.tan(TILT) * x];
  const rim = (th) => { const s = Math.sin(th); return [W * Math.cos(th), (s > 0 ? HU : HD) * Math.sign(s) * Math.abs(s) ** 0.85]; };
  const ellipse = ([cx, cy], rx, ry, n) => Array.from({ length: n }, (_, i) => [cx + rx * Math.cos(2 * Math.PI * i / n), cy + ry * Math.sin(2 * Math.PI * i / n)]);
  const hull = Array.from({ length: 24 }, (_, i) => tilt(rim(Math.PI * i / 12)));
  const tris = [];
  const fill = (poly, layer, col) => {
    if (poly.length < 3) return;
    const c = poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]);
    poly.forEach((p, i) => tris.push([[c, p, poly[(i + 1) % poly.length]], layer, col]));
  };
  fill(hull, 0, 'white');
  const ic = tilt([-0.001, -0.0005]);
  fill(clip(ellipse(ic, 0.0125, 0.0175, 16), hull), 1, 'iris');
  fill(clip(ellipse(ic, 0.0065, 0.0095, 12), hull), 2, 'dark');
  fill(clip(ellipse([ic[0] + 0.0045, ic[1] + 0.0055], 0.0048, 0.0048, 10), hull), 3, 'white');
  fill(clip(ellipse([ic[0] - 0.004, ic[1] - 0.0075], 0.0018, 0.0018, 8), hull), 3, 'white');
  const M = 14, inner = [], outer = [];
  for (let i = 0; i <= M; i++) {
    const th = Math.PI * (1 - i / M);
    const [x, y] = rim(th);
    const k = 0.003 + 0.0035 * (i / M);
    inner.push(tilt([x, y - 0.0006]));
    outer.push(tilt([x * (1 + 0.04 * i / M), y + k]));
  }
  for (let i = 0; i < M; i++) {
    tris.push([[inner[i], inner[i + 1], outer[i + 1]], 4, 'dark']);
    tris.push([[inner[i], outer[i + 1], outer[i]], 4, 'dark']);
  }
  const wing = tilt([W + 0.008, 0.0065]);
  tris.push([[inner[M], outer[M], wing], 4, 'dark']);
  tris.push([[inner[M], wing, tilt([W - 0.003, -0.002])], 4, 'dark']);

  const pos = [], uv = [], nrm = [];
  for (const side of [1, -1]) for (const [pts, layer, col] of tris) {
    const [a, b, c] = pts.map(([x, y]) => { const X = side * (CX + x), Y = CY + y; return [X, Y, surfaceZ(face, X, Y) + LIFT + layer * STEP]; });
    const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const len = Math.hypot(...n);
    if (len < 1e-14) continue;
    const flip = n[2] < 0;
    for (const v of flip ? [a, c, b] : [a, b, c]) { pos.push(...v); uv.push(...UV[col]); nrm.push(side * eyes.nrm[0], eyes.nrm[1], eyes.nrm[2]); }
  }
  const count = pos.length / 3;
  const joints = new Float64Array(count * 4), weights = new Float64Array(count * 4);
  for (let v = 0; v < count; v++) { joints[4 * v] = eyes.joints[0]; weights[4 * v] = 1; }
  return { ...eyes, pos: Float64Array.from(pos), uv: Float64Array.from(uv), nrm: Float64Array.from(nrm), joints, weights };
}
