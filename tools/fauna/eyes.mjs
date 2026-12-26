#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor, worldMatrices, sub, dot, cross, norm, len } from '../../catalog/tools/glb.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '../..');
const { bands, looks, models } = JSON.parse(readFileSync(join(HERE, 'eyes.json'), 'utf8'));
const HELP = `eyes.mjs <kit/model ... | all>

Adds a pair of eyes to an animal workfile. Looks and the spot per model are in
eyes.json: "at" is [% of the length from the front, % of the height from the
top], "size" the eye radius in % of the length, "replace" swaps the eye already
at that spot and gives the new radius as a multiple of the old one, "clear"
takes out old eyes first: [reach in % of the length, colormap cells], "paint"
keeps the old eye's surface and gives it the skin colour, "pieces" replaces the
two loose pieces in that colormap cell, wherever they sit, "rim" adds a lighter
edge for dark faces, a layer or rim in the band "coat" takes the skin's own colour
in another tone ("tone": darker above 0, lighter below), "lift" raises a flat eye
off the skin, "hug" lets a flat eye follow the curve of the skin,
"ahead" replaces "at" for eyes that look forward: [% of the half width from the
middle, % of the height from the top], found from the front. Models
that already have eyes from this tool are skipped. Works on models with one mesh
and one primitive; on a skinned model the eyes move with the skin they sit on.`;

const FLAT = 0.4, HUG = 0.18, SUNK = 0.9, LIFT = 0.04, SIDES = 12;
const uvOf = (name, y) => {
  const [col, row, top, bottom] = bands[name], t = Math.min(1, Math.max(0, (1 - y) / 2));
  return [(col + 0.5) / 16, (row + top + (bottom - top) * t) / 4];
};
const SHAPES = {
  round: (rx, ry, x = 0, y = 0) => {
    const n = Math.max(rx, ry) < 0.4 ? 8 : SIDES;
    return Array.from({ length: n }, (_, k) => { const a = (k / n) * 2 * Math.PI; return [x + Math.cos(a) * rx, y + Math.sin(a) * ry]; });
  },
  lens: (w, h, tilt) => Array.from({ length: SIDES }, (_, k) => {
    const a = (k / SIDES) * 2 * Math.PI, x = Math.cos(a) * w, y = Math.sin(a) * h * (1 - 0.3 * Math.abs(Math.cos(a)) ** 3);
    return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)];
  }),
  almond: (w, h, tilt) => Array.from({ length: SIDES }, (_, k) => {
    const half = SIDES / 2, over = k < half, x = over ? w - (2 * w * k) / half : -w + (2 * w * (k - half)) / half;
    const y = (over ? h : -h) * (1 - (x / w) ** 2);
    return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)];
  }),
};

function readBody(glb) {
  const { json } = glb, at = json.nodes.findIndex((n) => n.mesh !== undefined);
  if (json.meshes.length !== 1 || json.meshes[0].primitives.length !== 1) throw new Error('needs one mesh and one primitive');
  const w = worldMatrices(json)[at], skinned = json.nodes[at].skin !== undefined, shift = skinned ? [0, 0, 0] : [w[12], w[13], w[14]];
  if (!skinned && [0, 5, 10].some((i) => Math.abs(w[i] - 1) > 1e-6)) throw new Error('node is scaled or turned');
  const prim = json.meshes[0].primitives[0], of = (name) => readAccessor(glb, prim.attributes[name]).data;
  const p = of('POSITION'), n = of('NORMAL'), uv = of('TEXCOORD_0'), index = readAccessor(glb, prim.indices).data;
  const joints = skinned && of('JOINTS_0'), weights = skinned && of('WEIGHTS_0');
  const verts = Array.from({ length: p.length / 3 }, (_, i) => ({
    p: [0, 1, 2].map((k) => p[3 * i + k] + shift[k]), n: [n[3 * i], n[3 * i + 1], n[3 * i + 2]], uv: [uv[2 * i], uv[2 * i + 1]],
    ...(skinned && { bones: [...joints.slice(4 * i, 4 * i + 4)], pull: [...weights.slice(4 * i, 4 * i + 4)] }),
  }));
  const tris = [];
  for (let i = 0; i < index.length; i += 3) tris.push([verts[index[i]], verts[index[i + 1]], verts[index[i + 2]]]);
  return { tris, shift, prim, skinned };
}

const cellOf = (tri) => [0, 1].map((k) => Math.floor(((tri[0].uv[k] + tri[1].uv[k] + tri[2].uv[k]) / 3) * [16, 4][k])).join();

function crossings(tris, from, dir) {
  const hits = [];
  for (const tri of tris) {
    const [a, b, c] = tri.map((v) => v.p), e1 = sub(b, a), e2 = sub(c, a), h = cross(dir, e2), d = dot(e1, h);
    if (Math.abs(d) < 1e-14) continue;
    const s = sub(from, a), u = dot(s, h) / d, q = cross(s, e1), v = dot(dir, q) / d;
    if (u < 0 || v < 0 || u + v > 1) continue;
    const t = dot(e2, q) / d;
    if (t > 0) hits.push({ t, tri });
  }
  return hits;
}
const RAYS = [[0.11, 0.97, 0.21], [0.93, 0.31, 0.17], [-0.23, 0.29, 0.93]].map(norm);
const inside = (tris, p) => RAYS.filter((r) => crossings(tris, p, r).length % 2).length >= 2;

function outside(tris, side, y, z, far) {
  const hit = crossings(tris, [side * far, y, z], [-side, 0, 0]).sort((a, b) => a.t - b.t)[0];
  return hit && { p: [side * (far - hit.t), y, z], tri: hit.tri };
}

function facing(tris, x, y, far) {
  const hit = crossings(tris, [x, y, far], [0, 0, -1]).sort((a, b) => a.t - b.t)[0];
  return hit && { p: [x, y, far - hit.t], tri: hit.tri };
}

function patch(tris, seed) {
  const key = (v) => v.p.map((x) => Math.round(x * 1e5)).join(), cell = cellOf(seed);
  const found = new Set([seed]), seen = new Set(seed.map(key));
  for (let grew = true; grew;) {
    grew = false;
    for (const tri of tris) {
      if (found.has(tri) || cellOf(tri) !== cell || !tri.some((v) => seen.has(key(v)))) continue;
      found.add(tri);
      tri.forEach((v) => seen.add(key(v)));
      grew = true;
    }
  }
  return found;
}

const boundsOf = (points) => [Math.min, Math.max].map((f) => [0, 1, 2].map((k) => points.reduce((m, p) => f(m, p[k]), f === Math.min ? Infinity : -Infinity)));

function place(tris, look, spec) {
  const [lo, hi] = boundsOf(tris.flatMap((t) => t.map((v) => v.p)));
  const long = hi[2] - lo[2], far = Math.max(Math.abs(lo[0]), hi[0]) + long;
  const [front, down] = spec.at ?? [0, spec.ahead?.[1] ?? 0], z = hi[2] - (long * front) / 100, y = hi[1] - ((hi[1] - lo[1]) * down) / 100;
  const find = (list, side) => (spec.ahead ? facing(list, (side * hi[0] * spec.ahead[0]) / 100, y, far) : outside(list, side, y, z, far));
  const gone = new Set(), painted = [], eyes = [], pieces = [];
  for (const tri of spec.pieces ? tris : []) {
    if (cellOf(tri) === spec.pieces && !pieces.some((s) => s.has(tri))) pieces.push(patch(tris, tri));
  }
  const middle = (s) => [...s].flat().reduce((m, v) => m + v.p[0], 0) / (3 * s.size);
  pieces.sort((a, b) => middle(b) - middle(a));
  if (spec.pieces && pieces.length !== 2) throw new Error(`${pieces.length} pieces in that cell, not 2`);
  for (const side of [1, -1]) {
    const own = pieces[side > 0 ? 0 : 1], spot = own ? { p: [...own][0][0].p, tri: [...own][0] } : find(tris, side);
    if (!spot) throw new Error('no surface at that spot');
    let ground = spot.tri, centre = spot.p, r = (long * spec.size) / 100, skin = cellOf(spot.tri);
    let old = own ?? (spec.replace && !spec.clear && patch(tris, spot.tri));
    if (spec.clear) {
      const [reach, ...cells] = spec.clear, mid = (t) => [0, 1, 2].map((k) => (t[0].p[k] + t[1].p[k] + t[2].p[k]) / 3);
      old = new Set(tris.filter((t) => cells.includes(cellOf(t)) && len(sub(mid(t), spot.p)) < (long * reach) / 100));
      old.forEach((t) => gone.add(t));
      if (!spec.replace && !spec.paint) {
        tris = tris.filter((t) => !old.has(t));
        const bare = find(tris, side);
        ground = bare.tri;
        centre = bare.p;
        skin = cellOf(bare.tri);
      }
    }
    if (spec.replace) {
      const [a, b] = boundsOf([...old].flatMap((t) => t.map((v) => v.p)));
      old.forEach((t) => gone.add(t));
      centre = a.map((x, k) => (x + b[k]) / 2);
      r = (spec.replace * (b[1] - a[1] + b[2] - a[2])) / 4;
    }
    if (spec.replace || spec.paint) {
      const near = (t) => Math.min(...t.map((v) => len(sub(v.p, centre))));
      skin = cellOf(tris.filter((t) => !old.has(t)).reduce((m, t) => (near(t) < near(m) ? t : m)));
    }
    if (spec.paint) {
      const hide = tris.filter((t) => cellOf(t) === skin && !old.has(t)).flat();
      painted.push(...[...old].map((t) => t.map((v) => ({ ...v, uv: hide.reduce((m, h) => (len(sub(h.p, v.p)) < len(sub(m.p, v.p)) ? h : m)).uv }))));
    }
    let face;
    if (look.ball) {
      face = norm([side * look.face[0], look.face[1], look.face[2]]);
      centre = [centre[0] + side * look.out * r, centre[1] + look.up * r, centre[2]];
    } else if (spec.ahead) {
      const [a, b, c] = ground.map((v) => v.p);
      face = norm(cross(sub(b, a), sub(c, a)));
    } else {
      const around = Array.from({ length: 12 }, (_, k) => outside(tris, side, y + Math.sin((k / 6) * Math.PI) * r, z + Math.cos((k / 6) * Math.PI) * r, far)?.p)
        .map((p) => (p && Math.abs(p[0] - centre[0]) < 1.5 * r ? p : null));
      let sum = [0, 0, 0];
      around.forEach((a, k) => {
        const b = around[(k + 1) % 12];
        if (!a || !b) return;
        const c = cross(sub(a, centre), sub(b, centre)), s = c[0] * side < 0 ? -1 : 1;
        sum = sum.map((x, i) => x + s * c[i]);
      });
      face = norm(sum);
      const rise = Math.min(0.25 * r, Math.max(0, ...around.filter(Boolean).map((p) => dot(sub(p, centre), face))));
      if (!spec.hug) centre = centre.map((x, k) => x + face[k] * rise);
    }
    if (!(Math.abs(len(face) - 1) < 0.01)) throw new Error('the skin at that spot is too small or too curved');
    eyes.push({ centre, r, face, skin });
  }
  return { gone, painted, eyes };
}

function build(look, spec, { centre, r, face, skin }, body) {
  const up = norm(sub([0, 1, 0], face.map((x) => x * face[1])));
  let fore = cross(up, face);
  if (fore[2] < 0) fore = fore.map((x) => -x);
  const mirrored = dot(cross(fore, up), face) < 0, out = [];
  const turn = ([x, y, z]) => fore.map((f, k) => f * x + up[k] * y + face[k] * z);
  const vert = (p, n, uv) => ({ p: turn(p).map((x, k) => centre[k] + r * x), n: norm(turn(n)), uv });
  const strip = (a, b) => a.forEach((_, k) => {
    const j = (k + 1) % a.length;
    for (const t of [[a[k], b[k], b[j]], [a[k], b[j], a[j]]]) if (t[0] !== t[2] && t[1] !== t[2] && t[0] !== t[1]) out.push(mirrored ? [t[0], t[2], t[1]] : t);
  });
  const ring = (f) => Array.from({ length: SIDES }, (_, k) => f((k / SIDES) * 2 * Math.PI));
  const polar = (th, ph) => [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];

  const base = body.filter((t) => cellOf(t) === skin).flat().reduce((m, v) => { const d = len(sub(v.p, centre)); return d < m.d ? { d, uv: v.uv } : m; }, { d: Infinity }).uv;
  const tint = (band, y) => {
    if (band !== 'coat') return uvOf(band, y);
    const row = Math.floor(base[1] * 4), now = base[1] * 4 - row, tone = spec.tone ?? (now > 0.35 ? -0.16 : 0.14);
    return [base[0], (row + Math.min(0.95, Math.max(0.04, now + tone - 0.04 * y))) / 4];
  };
  const outlines = look.layers.map(([shape, band, ...size]) => ({ band, line: SHAPES[shape](...size) }));
  if (spec.rim) outlines.unshift({ band: spec.rim, line: outlines[0].line.map((q) => q.map((x) => x * 1.24)) });
  const rx = look.ball ? 1 : Math.max(...outlines[0].line.map((q) => Math.abs(q[0])));
  const ry = look.ball ? 1 : Math.max(...outlines[0].line.map((q) => Math.abs(q[1])));
  const h = look.ball ? 1 : spec.hug ? look.dome ?? HUG : FLAT;
  const skinAt = (x, y) => {
    if (!spec.hug) return 0;
    const from = turn([x, y, 3]).map((v, k) => centre[k] + r * v), hits = crossings(body, from, face.map((v) => -v)).map((q) => 3 - q.t / r);
    return hits.length ? Math.max(-1.5, Math.min(0.6, Math.max(...hits))) : -1.5;
  };
  const height = (x, y) => skinAt(x, y) + h * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2 - (y / ry) ** 2)) + (spec.hug ? LIFT + (spec.lift ?? 0) : 0);
  const slope = (x, y) => [(x / rx ** 2) * h, (y / ry ** 2) * h, Math.sqrt(Math.max(0.08, 1 - (x / rx) ** 2 - (y / ry) ** 2))];

  if (look.ball) {
    const rings = Array.from({ length: 7 }, (_, a) => ring((ph) => { const q = polar((a / 6) * Math.PI, ph); return vert(q, q, uvOf(look.ball, q[1])); }));
    rings[0].fill(rings[0][0]);
    rings[6].fill(rings[6][0]);
    for (let a = 0; a < 6; a++) strip(rings[a], rings[a + 1]);
  }
  outlines.forEach(({ band, line }, i) => {
    const lowest = !look.ball && i === 0, lift = look.ball ? LIFT * (i + 1) : (look.step ?? LIFT) * i;
    const cx = line.reduce((s, q) => s + q[0], 0) / line.length, cy = line.reduce((s, q) => s + q[1], 0) / line.length;
    const at = (t) => line.map(([x, y]) => {
      const a = cx + (x - cx) * t, b = cy + (y - cy) * t;
      return vert([a, b, height(a, b) + lift], slope(a, b), tint(band, b / ry));
    });
    const hub = at(0), rings = [hub.fill(hub[0]), ...(line.length > 8 ? [at(0.7)] : []), at(1)];
    const wall = (z) => line.map(([x, y]) => vert([x, y, z(x, y)], [x - cx, y - cy, 0.2], tint(band, y / ry)));
    rings.slice(1).forEach((b, k) => strip(rings[k], b));
    strip(wall((x, y) => height(x, y) + lift), wall((x, y) => (lowest ? skinAt(x, y) - (spec.hug ? LIFT : SUNK) : height(x, y) - (look.step ?? LIFT))));
  });
  if (look.lid) {
    const { open, top, bottom, cut, tilt, size } = look.lid;
    const skinVerts = body.filter((t) => cellOf(t) === skin).flat();
    const skinUv = (p) => skinVerts.reduce((m, v) => { const d = len(sub(v.p, p)); return d < m.d ? { d, uv: v.uv } : m; }, { d: Infinity }).uv;
    const mouth = (ph) => {
      const s = Math.sin(ph), full = (open / 180) * Math.PI * (s > 0 ? 1 - (1 - top) * s : 1 + (1 - bottom) * s);
      const drop = cut === undefined ? 0 : s - tilt * Math.cos(ph);
      return drop > 0 ? Math.min(full, Math.asin(Math.min(1, cut / drop))) : full;
    };
    const shell = (a, scale) => ring((ph) => {
      const o = mouth(ph), q = polar(o + a * (Math.PI * 0.97 - o), ph), v = vert(q.map((x) => x * scale), a ? q : [q[0] * 0.4, q[1] * 0.4, 1]);
      return { ...v, uv: skinUv(v.p) };
    });
    const edge = 1.13, steps = [0, 0.2, 0.45, 0.7, 1];
    const rings = [shell(0, 0.96), ...steps.map((a) => shell(a, Math.min(size, edge + (size - edge) * a * 5)))];
    rings.slice(1).forEach((b, k) => strip(rings[k], b));
  }
  return out.filter((t) => {
    const mid = t[0].p.map((x, k) => (x + t[1].p[k] + t[2].p[k]) / 3);
    return ![mid, ...t.map((v) => v.p)].every((p) => inside(body, p));
  });
}

function write(path, glb, { prim, shift, skinned }, tris) {
  const { json } = glb, order = new Map(), verts = [];
  const index = tris.flat().map((v) => {
    const id = [...v.p, ...v.n, ...v.uv, ...(v.bones ?? []), ...(v.pull ?? [])].map((x) => x.toFixed(7)).join();
    if (!order.has(id)) { order.set(id, verts.length); verts.push(v); }
    return order.get(id);
  });
  const parts = [], views = [], accessors = [];
  const add = (data, type, width, target, extra = {}) => {
    const bytes = Buffer.from(data.buffer), byteOffset = parts.reduce((s, b) => s + b.length, 0);
    parts.push(bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4));
    views.push({ buffer: 0, byteOffset, byteLength: bytes.length, ...(target && { target }) });
    accessors.push({ bufferView: views.length - 1, componentType: data instanceof Float32Array ? 5126 : data instanceof Uint8Array ? 5121 : 5123, count: data.length / width, type, ...extra });
    return accessors.length - 1;
  };
  const moved = new Map(), WIDTH = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 };
  const carry = (id) => {
    if (!moved.has(id)) {
      const { type, min, max } = json.accessors[id];
      if (json.accessors[id].componentType !== 5126) throw new Error('animation data is not float');
      moved.set(id, add(new Float32Array(readAccessor(glb, id).data), type, WIDTH[type], undefined, { ...(min && { min }), ...(max && { max }) }));
    }
    return moved.get(id);
  };
  json.animations?.forEach((a) => a.samplers.forEach((s) => { s.input = carry(s.input); s.output = carry(s.output); }));
  json.skins?.forEach((s) => { if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = carry(s.inverseBindMatrices); });
  const points = verts.map((v) => sub(v.p, shift).map(Math.fround)), [min, max] = boundsOf(points);
  prim.attributes = {
    POSITION: add(new Float32Array(points.flat()), 'VEC3', 3, 34962, { min, max }),
    NORMAL: add(new Float32Array(verts.flatMap((v) => v.n)), 'VEC3', 3, 34962),
    TEXCOORD_0: add(new Float32Array(verts.flatMap((v) => v.uv)), 'VEC2', 2, 34962),
    ...(skinned && {
      JOINTS_0: add(new Uint8Array(verts.flatMap((v) => v.bones)), 'VEC4', 4, 34962),
      WEIGHTS_0: add(new Float32Array(verts.flatMap((v) => v.pull)), 'VEC4', 4, 34962),
    }),
  };
  prim.indices = add(new Uint16Array(index), 'SCALAR', 1, 34963);
  const bin = Buffer.concat(parts);
  writeGlb(path, { ...json, accessors, bufferViews: views, buffers: [{ byteLength: bin.length }] }, bin, writeFileSync);
}

const args = process.argv.slice(2);
if (!args.length || args.includes('--help')) { console.log(HELP); process.exit(args.length ? 0 : 1); }
for (const id of args.includes('all') ? Object.keys(models) : args) {
  const spec = models[id], path = join(ROOT, 'kits/workfiles', `${id}.glb`);
  if (!spec) throw new Error(`${id}: not in eyes.json`);
  const glb = readGlb(path), extras = (glb.json.asset.extras ??= {});
  if (extras.eyes) { console.log(`${id}: has ${extras.eyes} eyes already`); continue; }
  const body = readBody(glb), look = looks[spec.look], { gone, painted, eyes } = place(body.tris, look, spec);
  const kept = [...body.tris.filter((t) => !gone.has(t)), ...painted], added = eyes.flatMap((eye) => {
    const near = kept.flat().reduce((m, v) => (len(sub(v.p, eye.centre)) < len(sub(m.p, eye.centre)) ? v : m));
    return build(look, spec, eye, spec.clear || spec.pieces ? kept : body.tris).map((t) => t.map((v) => (body.skinned ? { ...v, bones: near.bones, pull: near.pull } : v)));
  });
  extras.eyes = spec.look;
  write(path, glb, body, [...kept, ...added]);
  console.log(`${id}: ${spec.look}, ${body.tris.length} -> ${kept.length + added.length} tris`);
}
