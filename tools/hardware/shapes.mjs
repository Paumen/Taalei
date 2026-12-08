import { sub, dot, cross, norm } from '../../catalog/tools/glb.mjs';

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const H = Math.PI / 2;

export function shade(mesh) {
  const nrm = mesh.pos.map(() => [0, 0, 0]);
  for (let t = 0; t < mesh.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => mesh.pos[mesh.idx[t + j]]);
    const n = cross(sub(b, a), sub(c, a));
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) nrm[mesh.idx[t + j]][k] += n[k];
  }
  return { ...mesh, nrm: nrm.map(norm) };
}

function skin(rows, closed = false, wrap = true) {
  const pos = [], idx = [], start = [];
  for (const row of rows) { start.push(pos.length); pos.push(...row); }
  const n = rows.length;
  for (let i = 0; i + 1 < n || (closed && i < n); i++) {
    const A = rows[i], B = rows[(i + 1) % n], sa = start[i], sb = start[(i + 1) % n];
    const sides = Math.max(A.length, B.length);
    if (A.length === 1 && B.length === 1) continue;
    for (let s = 0; s < (wrap ? sides : sides - 1); s++) {
      const t = (s + 1) % sides;
      const a = sa + (A.length === 1 ? 0 : s), b = sa + (A.length === 1 ? 0 : t);
      const c = sb + (B.length === 1 ? 0 : s), d = sb + (B.length === 1 ? 0 : t);
      if (A.length === 1) idx.push(a, d, c);
      else if (B.length === 1) idx.push(a, b, c);
      else idx.push(a, b, c, b, d, c);
    }
  }
  return shade({ pos, idx });
}

export function spin(profile, sides, at = [0, 0, 0], span = 1) {
  const wrap = span === 1;
  return skin(profile.map(([r, z]) => (r === 0 ? [add(at, [0, 0, z])] : Array.from({ length: wrap ? sides : sides + 1 }, (_, s) => {
    const t = (s / sides) * Math.PI * 2 * span;
    return add(at, [r * Math.cos(t), r * Math.sin(t), z]);
  }))), false, wrap);
}

export function arc(radial, axial, zc, a0, a1, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const r = radial * Math.cos(a);
    out.push([Math.abs(r) < 1e-9 ? 0 : r, zc + axial * Math.sin(a)]);
  }
  return out;
}

export const ball = (c, r, sq, sides, lat = 6) => spin(arc(r, r * sq, 0, -H, H, lat), sides, c);
export const dome = (c, r, h, sides, lat = 3) => spin(arc(r, h, 0, 0, H, lat), sides, c);

export function rod(points, sides, opt = {}) {
  const n = points.length;
  const P = points.map((q) => q.p), rad = points.map((q) => q.r);
  const tan = P.map((_, i) => norm(sub(P[Math.min(i + 1, n - 1)], P[Math.max(i - 1, 0)])));
  let u = norm(cross(tan[0], Math.abs(tan[0][2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  const frames = tan.map((t) => { u = norm(sub(u, mul(t, dot(u, t)))); return [u, cross(t, u)]; });
  const ring = (c, f, r) => Array.from({ length: sides }, (_, s) => {
    const a = (s / sides) * Math.PI * 2;
    return add(c, add(mul(f[0], r * Math.cos(a)), mul(f[1], r * Math.sin(a))));
  });
  const rows = [];
  const cap = (i, sign) => {
    const c = P[i], t = mul(tan[i], sign), r = rad[i];
    const mid = ring(add(c, mul(t, r * 0.7)), frames[i], r * 0.72);
    const tip = [add(c, mul(t, r))];
    return sign < 0 ? [tip, mid] : [mid, tip];
  };
  if (opt.caps !== false) rows.push(...cap(0, -1));
  for (let i = 0; i < n; i++) rows.push(ring(P[i], frames[i], rad[i]));
  if (opt.caps !== false) rows.push(...cap(n - 1, 1));
  return skin(rows);
}

export const turn = (mesh, f) => shade({ pos: mesh.pos.map(f), idx: mesh.idx });
export const flip = (mesh) => shade({ pos: mesh.pos, idx: mesh.idx.flatMap((_, i, a) => (i % 3 ? [] : [a[i], a[i + 2], a[i + 1]])) });

export function join(...parts) {
  const out = { pos: [], nrm: [], idx: [] };
  for (const p of parts.flat(3)) {
    if (!p) continue;
    const base = out.pos.length;
    out.pos.push(...p.pos); out.nrm.push(...p.nrm); out.idx.push(...p.idx.map((i) => i + base));
  }
  return out;
}
