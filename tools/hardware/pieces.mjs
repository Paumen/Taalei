import { spin, arc, ball, dome, rod, turn, join } from './shapes.mjs';

const H = Math.PI / 2;

const even = (pts, n) => {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const out = [];
  let j = 0;
  for (let k = 0; k <= n; k++) {
    const t = (d[d.length - 1] * k) / n;
    while (j < pts.length - 2 && d[j + 1] < t) j++;
    const f = (t - d[j]) / (d[j + 1] - d[j] || 1);
    out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f]);
  }
  return out;
};

const bow = (a, h, n, steps, z0 = 0) => {
  const fine = [];
  for (let i = 0; i <= 200; i++) {
    const t = (Math.PI * i) / 200, c = Math.cos(t), s = Math.sin(t);
    fine.push([-a * Math.sign(c) * Math.abs(c) ** (2 / n), z0 + h * Math.abs(s) ** (2 / n)]);
  }
  return even(fine, steps);
};

const arch = (path, sides, rAt) => rod(path.map(([x, z], i) => ({ p: [x, 0, z], r: rAt(i / (path.length - 1)) })), sides, { caps: false });

const lever = (r, zt, rb, len, sides, tip = true, nb = 3) => {
  const pts = [{ p: [0, 0, -0.002], r }, { p: [0, 0, zt - rb], r }];
  for (let i = 1; i <= nb; i++) {
    const a = (H * i) / nb;
    pts.push({ p: [-rb * (1 - Math.cos(a)), 0, zt - rb + rb * Math.sin(a)], r });
  }
  const end = len - r;
  pts.push({ p: [-(rb + end) / 2, 0, zt], r }, { p: [-end, 0, zt], r });
  if (tip) for (const [d, k] of [[0.6, 0.8], [1, 0.001]]) pts.push({ p: [-end - r * d, 0, zt], r: r * k });
  return rod(pts, sides, { caps: false });
};

export const LENGTH = 0.12;
export const BAND = { wood: [2, 0], steel: [15, 3], gold: [6, 0] };

export const PIECES = [
  { name: 'wood-knob', material: 'wood', kind: 'knob', make: () => spin(arc(0.022, 0.022, 0.014, Math.asin(-0.014 / 0.022), H, 5), 12) },
  { name: 'wood-handle', material: 'wood', kind: 'handle', make: (L) => { const r = 0.011, a = L / 2 - r; return arch([[-a, -0.016], ...bow(a, Math.min(a, 0.032), 2, 8, -0.002), [a, -0.016]], 8, () => r); } },
  { name: 'wood-door', material: 'wood', kind: 'door', make: () => turn(lever(0.015, 0.042, 0.019, 0.112, 8), (p) => p.map((v) => v * 1.15)) },
  { name: 'steel-knob', material: 'steel', kind: 'knob', make: () => join(spin([[0.015, 0], [0.015, 0.003], [0.0085, 0.006], [0.0085, 0.014]], 10), spin(arc(0.022, 0.0165, 0.0255, -0.95, H, 5), 10)) },
  { name: 'steel-handle', material: 'steel', kind: 'handle', make: (L) => { const r = 0.01, a = L / 2 - r, e = 0.026, m = a - e, top = 0.023, c = 0.06 * a, q = Array.from({ length: 5 }, (_, k) => { const t = (H * k) / 4; return [-a + e * (1 - Math.cos(t) ** (2 / 2.3)), (top - c + 0.002) * Math.sin(t) ** (2 / 2.3)]; }), half = [...q, [-0.6 * m, top - c + 0.002], [-0.3 * m, top - c + 0.002]], path = [...half, [0, top - c + 0.002], ...half.slice().reverse().map(([x, z]) => [-x, z])]; return arch(path.map(([x, z]) => [x, z - 0.002 + c * (1 - (x / a) ** 2)]), 8, () => r); } },
  { name: 'steel-door', material: 'steel', kind: 'door', make: () => join(dome([0, 0, 0], 0.026, 0.008, 10, 2), lever(0.0145, 0.042, 0.019, 0.11, 8)) },
  { name: 'gold-knob', material: 'gold', kind: 'knob', make: () => spin([[0.0145, 0], [0.0145, 0.002], [0.0105, 0.005], [0.007, 0.009], [0.007, 0.012], ...arc(0.017, 0.0105, 0.0225, -1.0, H, 5)], 10) },
  { name: 'gold-handle', material: 'gold', kind: 'handle', make: (L) => { const h = L * 0.34, zt = 0.016, rb = 0.007, s = 0.5 * (h - rb), k = rb * (1 - Math.SQRT1_2), left = [[-h, -0.001, 0.0065], [-h, zt - rb, 0.005], [-h + k, zt - k, 0.005], [-h + rb, zt, 0.005], [-s, zt, 0.005], [-s / 2, zt, 0.0068]]; return rod([...left, [0, zt, 0.0078], ...left.slice().reverse().map(([x, z, r]) => [-x, z, r])].map(([x, z, r]) => ({ p: [x, 0, z], r })), 8, { caps: false }); } },
  { name: 'gold-door', material: 'gold', kind: 'door', make: () => turn(join(spin([[0.019, 0], [0.019, 0.002], [0.014, 0.0055], [0.0085, 0.0075], [0.0085, 0.011], [0.006, 0.0128]], 10), rod([[0, 0.009, 0.0065], [0, 0.026, 0.0065], [-0.003, 0.033, 0.0065], [-0.011, 0.036, 0.0065], [-0.026, 0.036, 0.0072], [-0.044, 0.036, 0.0088], [-0.06, 0.036, 0.0092], [-0.073, 0.036, 0.0072], [-0.0775, 0.036, 0.0056], [-0.08, 0.036, 0.00001]].map(([x, z, r]) => ({ p: [x, 0, z], r })), 8, { caps: false })), (p) => p.map((v) => v * 1.15)) },
];
