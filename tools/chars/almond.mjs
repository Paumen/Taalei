const W = 0.023, HU = 0.0145, HD = 0.0105, TILT = 6 * Math.PI / 180, IR = 0.0108, PR = 0.005, LID = 0.0034;
const CX = 0.0577, CY = 0.4865, LIFT = 0.0012, STEP = 0.0005;
const UV = { white: [0.3438, 0.5125], dark: [0.4063, 0.4875], iris: [0.09, 0.2] };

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

export function almondEyes(face, eyes) {
  const tilt = ([x, y]) => [x, y + Math.tan(TILT) * x];
  const rim = (th) => { const s = Math.sin(th); return [W * Math.cos(th), (s > 0 ? HU : HD) * Math.sign(s) * Math.abs(s) ** 1.3]; };
  const circle = (c, r, n) => Array.from({ length: n }, (_, i) => [c[0] + r * Math.cos(2 * Math.PI * i / n), c[1] + r * Math.sin(2 * Math.PI * i / n)]);
  const tris = [];
  const fan = (pts, c, layer, col) => pts.forEach((p, i) => tris.push([[c, p, pts[(i + 1) % pts.length]], layer, col]));
  fan(Array.from({ length: 20 }, (_, i) => tilt(rim(Math.PI * i / 10))), [0, 0], 0, 'white');
  const ic = tilt([0, 0.0018]);
  fan(circle(ic, IR, 14), ic, 1, 'iris');
  fan(circle(ic, PR, 10), ic, 2, 'dark');
  const hc = [ic[0] + IR * 0.3, ic[1] + IR * 0.3];
  fan(circle(hc, IR * 0.24, 8), hc, 3, 'white');
  const M = 12, inner = [], outer = [];
  for (let i = 0; i <= M; i++) {
    const th = Math.PI * (1 - i / M);
    const [x, y] = rim(th);
    const dx = -Math.cos(th) * HU, dy = Math.sin(th) * W, l = Math.hypot(dx, dy) || 1;
    const k = LID * (0.35 + 0.65 * i / M);
    inner.push(tilt([x - 0.0004 * dx / l, y - 0.0004 * dy / l]));
    outer.push(tilt([x + k * dx / l, y + k * dy / l]));
  }
  for (let i = 0; i < M; i++) {
    tris.push([[inner[i], inner[i + 1], outer[i + 1]], 4, 'dark']);
    tris.push([[inner[i], outer[i + 1], outer[i]], 4, 'dark']);
  }
  const wing = tilt([W + 0.007, 0.005]);
  tris.push([[inner[M], outer[M], wing], 4, 'dark']);
  tris.push([[inner[M], wing, tilt([W - 0.002, -0.0012])], 4, 'dark']);

  const pos = [], uv = [], nrm = [];
  for (const side of [1, -1]) for (const [pts, layer, col] of tris) {
    const [a, b, c] = pts.map(([x, y]) => { const X = side * (CX + x), Y = CY + y; return [X, Y, surfaceZ(face, X, Y) + LIFT + layer * STEP]; });
    const u = b.map((v, i) => v - a[i]), w = c.map((v, i) => v - a[i]);
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const flip = n[2] < 0;
    if (flip) n = n.map((v) => -v);
    const len = Math.hypot(...n) || 1;
    for (const v of flip ? [a, c, b] : [a, b, c]) { pos.push(...v); uv.push(...UV[col]); nrm.push(...n.map((q) => q / len)); }
  }
  const count = pos.length / 3;
  const joints = new Float64Array(count * 4), weights = new Float64Array(count * 4);
  for (let v = 0; v < count; v++) { joints[4 * v] = eyes.joints[0]; weights[4 * v] = 1; }
  return { ...eyes, pos: Float64Array.from(pos), uv: Float64Array.from(uv), nrm: Float64Array.from(nrm), joints, weights };
}
