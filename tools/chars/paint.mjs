import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ShapeUtils, Vector2 } from '../../catalog/app/vendor/three.module.min.js';
import { colormap, islands, writeSkinnedPart } from './glb.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = join(ROOT, 'tools/chars/paints');
const BANDS = JSON.parse(readFileSync(join(ROOT, 'lint/materials.json'), 'utf8')).bands;
const CELLS = Object.entries(BANDS).filter(([name, cell]) => cell && !['glass', 'tan'].includes(name)).map(([, cell]) => cell.split(',').map(Number));

const EYE = { u: 104, v: 146, half: 34 };
const MOUTH = { v: 193, y: 0.432 };
const CHIN = { v: 220, y: 0.37 };
const LAYER = (k) => 0.001 + k * 0.0006;
const MIN_NZ = 0.15;
const isSkin = ([r, g, b]) => r > 195 && g > 165 && g < 200 && b > 115 && b < 150 && r - b > 60;
const SAME_FRONT = 0.0004;

const toFace = (eye) => ([u, v]) => {
  const s = eye.x / EYE.half, x = (u - EYE.u) * s;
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
  const depth = rings.map((r, i) => rings.filter((o, j) => j !== i && inside(r[0], o)).length);
  const tris = [];
  rings.forEach((outer, i) => {
    if (depth[i] % 2) return;
    const holes = rings.filter((h, j) => depth[j] === depth[i] + 1 && inside(h[0], outer));
    const v2 = (r) => r.map(([x, y]) => new Vector2(x, y));
    const all = [outer, ...holes].flat();
    for (const [a, b, c] of ShapeUtils.triangulateShape(v2(outer), holes.map(v2))) tris.push([all[a], all[b], all[c]]);
  });
  return tris;
}

export function readDesign(file) {
  const svg = readFileSync(file, 'utf8');
  return [...svg.matchAll(/<path d="([^"]+)" fill="(#[0-9a-f]{6})"/g)].map(([, d, fill]) => {
    const rings = d.split('Z').map((s) => s.trim()).filter(Boolean).map((s) => [...s.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]));
    const clean = rings.map((r) => simplify(r, 0.8)).filter((r) => r.length >= 3 && Math.abs(area(r)) > 1.5);
    return { rgb: [1, 3, 5].map((i) => parseInt(fill.slice(i, i + 2), 16)), tris: triangulate(clean) };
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
    const P = [0, 1, 2].map((k) => [...face.pos.subarray(t * 9 + k * 3, t * 9 + k * 3 + 3)]);
    const u = P[1].map((x, i) => x - P[0][i]), v = P[2].map((x, i) => x - P[0][i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n);
    if (!len || n[2] / len < MIN_NZ) continue;
    out.push({ t, P, n: n.map((x) => x / len), min: [Math.min(P[0][0], P[1][0], P[2][0]), Math.min(P[0][1], P[1][1], P[2][1])], max: [Math.max(P[0][0], P[1][0], P[2][0]), Math.max(P[0][1], P[1][1], P[2][1])] });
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

function project(face, eye, layers, color) {
  const front = frontTris(face, color);
  const map = toFace(eye);
  const pos = [], nrm = [], uv = [], joints = [], weights = [];
  layers.forEach((layer, k) => {
    const cell = snap(layer.rgb, color);
    for (const tri of layer.tris) {
      const pieces = [EYE.v, MOUTH.v].reduce((list, cut) => list.flatMap((poly) => [clipHalf(poly, [0, cut], [1, cut]), clipHalf(poly, [1, cut], [0, cut])]).filter((p) => p.length >= 3), [tri]);
      for (const piece of pieces) {
        const m = piece.map(map);
        const lo = [Math.min(...m.map((p) => p[0])), Math.min(...m.map((p) => p[1]))], hi = [Math.max(...m.map((p) => p[0])), Math.max(...m.map((p) => p[1]))];
        for (const f of front) {
          if (f.max[0] < lo[0] || f.min[0] > hi[0] || f.max[1] < lo[1] || f.min[1] > hi[1]) continue;
          const poly = clipTri(m, f.P.map((p) => [p[0], p[1]]));
          if (poly.length < 3 || Math.abs(area(poly)) < 1e-9) continue;
          const c = poly.reduce((s, p) => [s[0] + p[0] / poly.length, s[1] + p[1] / poly.length], [0, 0]);
          if (topAt(front, c) !== f) continue;
          const lift = (p) => {
            const l = bary(f.P, p);
            const z = l[0] * f.P[0][2] + l[1] * f.P[1][2] + l[2] * f.P[2][2];
            const off = LAYER(k);
            const vn = [0, 1, 2].map((a) => l.reduce((s, w, i) => s + w * face.nrm[(f.t * 3 + i) * 3 + a], 0));
            const len = Math.hypot(...vn) || 1;
            const n = vn.map((x) => x / len);
            return { p: [p[0] + n[0] * off, p[1] + n[1] * off, z + n[2] * off], n };
          };
          const ccw = area(poly) > 0 ? poly : [...poly].reverse();
          const L = ccw.map(lift);
          const src = f.t * 3;
          for (let i = 1; i < L.length - 1; i++) for (const q of [L[0], L[i], L[i + 1]]) {
            pos.push(...q.p);
            nrm.push(...q.n);
            uv.push(...cell);
            joints.push(...face.joints.subarray(src * 4, src * 4 + 4));
            weights.push(...face.weights.subarray(src * 4, src * 4 + 4));
          }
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
    const p = [-0.15 + i * 0.01, 0.35 + j * 0.0115];
    const f = topAt(front, p);
    const l = f && bary(f.P, p);
    out.push(f ? l[0] * f.P[0][2] + l[1] * f.P[1][2] + l[2] * f.P[2][2] : null);
  }
  return out;
};
const sameFront = (a, b) => a.length === b.length && a.every((z, i) => (z == null) === (b[i] == null) && (z == null || Math.abs(z - b[i]) < SAME_FRONT));

const eyeAt = (eyes) => {
  const right = islands(eyes).filter((i) => i.min[0] > 0).sort((a, b) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) - (a.max[0] - a.min[0]) * (a.max[1] - a.min[1]))[0];
  return { x: (right.min[0] + right.max[0]) / 2, y: (right.min[1] + right.max[1]) / 2 };
};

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
  for (const file of readdirSync(SRC).filter((f) => f.endsWith('.svg')).sort()) {
    const layers = readDesign(join(SRC, file));
    const id = `paint-${file.replace(/\.svg$/, '')}`;
    const fits = {};
    let tris = 0;
    const colours = new Set();
    for (const { ids, rep, eye } of shapes) {
      const { glb, soup } = faces.get(rep);
      const paint = project(soup, eye, layers, color);
      const name = rep === plainFace ? id : `${id}.${rep}`;
      writeSkinnedPart(join(out, `${name}.glb`), glb, paint, name, { taalei: { part: 'paint', from: `tools/chars/paints/${file}`, face: rep } });
      for (const f of ids) fits[f] = name;
      if (rep === plainFace) tris = paint.index.length / 3;
      for (let t = 0; t < paint.uv.length; t += 2) colours.add('#' + color(paint.uv[t], paint.uv[t + 1]).map((x) => x.toString(16).padStart(2, '0')).join(''));
    }
    entries.push({ id, slot: 'paint', style: 'paint', from: `tools/chars/paints/${file}`, users: [], tris, colours: [...colours], fits });
  }
  return { entries, shapes: shapes.length };
}
