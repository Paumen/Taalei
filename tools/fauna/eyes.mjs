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
keeps the old eye's surface and gives it the skin colour (true) or a band, "on"
puts the new eye on top of the old one, "size" in % of the old eye, "pieces"
takes the two loose pieces in that colormap cell as the old eyes, wherever they
sit, a layer
in the band "coat" takes the skin's own colour in another tone ("tone": darker
above 0, lighter below), "ahead" replaces "at" for eyes that look forward: [% of
the half width from the middle, % of the height from the top], found from the
front. Every layer is one thin sheet that follows the surface under it; light
models get fewer sides. Models that already have eyes from this tool are
skipped. Works on models with one mesh and one primitive; on a skinned model
the eyes move with the skin they sit on.`;

const LIFT = 0.035, SIDES = 12, FEW = 10, THIN = 0.0004, LIGHT = 1000;
const uvOf = (name, y) => {
  const [col, row, top, bottom] = bands[name], t = Math.min(1, Math.max(0, (1 - y) / 2));
  return [(col + 0.5) / 16, (row + top + (bottom - top) * t) / 4];
};
const turned = (points, tilt = 0) => points.map(([x, y]) => [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)]);
const SHAPES = {
  round: (n, rx, ry, x = 0, y = 0) => {
    const count = Math.max(rx, ry) > 0.4 ? n : n === FEW ? 4 : 6;
    return Array.from({ length: count }, (_, k) => { const a = (k / count) * 2 * Math.PI + (count === 4 ? 0.5 : 0); return [x + Math.cos(a) * rx, y + Math.sin(a) * ry]; });
  },
  lens: (n, w, h, tilt) => turned(Array.from({ length: n }, (_, k) => {
    const a = (k / n) * 2 * Math.PI;
    return [Math.cos(a) * w, Math.sin(a) * h * (1 - 0.3 * Math.abs(Math.cos(a)) ** 3)];
  }), tilt),
  almond: (n, w, h, tilt) => turned(Array.from({ length: n }, (_, k) => {
    const half = n / 2, over = k < half, x = over ? w - (2 * w * k) / half : -w + (2 * w * (k - half)) / half;
    return [x, (over ? h : -h) * (1 - (x / w) ** 2)];
  }), tilt),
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
    if (spec.on) {
      const on = own ?? patch(tris, spot.tri), [a, b] = boundsOf([...on].flatMap((t) => t.map((v) => v.p)));
      r = (spec.size / 100) * (b[1] - a[1] + b[2] - a[2]) / 4;
      centre = a.map((x, k) => (x + b[k]) / 2);
      if (typeof spec.paint === 'string') {
        on.forEach((t) => gone.add(t));
        painted.push(...[...on].map((t) => t.map((v) => ({ ...v, uv: uvOf(spec.paint, (2 * v.p[1] - a[1] - b[1]) / (b[1] - a[1])) }))));
      }
    }
    if (spec.replace || spec.paint === true) {
      const near = (t) => Math.min(...t.map((v) => len(sub(v.p, centre))));
      skin = cellOf(tris.filter((t) => !old.has(t)).reduce((m, t) => (near(t) < near(m) ? t : m)));
    }
    if (spec.paint === true) {
      const hide = tris.filter((t) => cellOf(t) === skin && !old.has(t)).flat();
      painted.push(...[...old].map((t) => t.map((v) => ({ ...v, uv: hide.reduce((m, h) => (len(sub(h.p, v.p)) < len(sub(m.p, v.p)) ? h : m)).uv }))));
    }
    let face;
    if (look.ball) {
      face = norm([side * look.face[0], look.face[1], look.face[2]]);
      centre = [centre[0] + side * look.out * r, centre[1] + look.up * r, centre[2]];
    } else if (look.face) {
      face = norm([side * look.face[0], look.face[1], look.face[2]]);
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
  const mirrored = dot(cross(fore, up), face) < 0, light = body.length < LIGHT, sides = light ? FEW : SIDES, out = [];
  const turn = ([x, y, z]) => fore.map((f, k) => f * x + up[k] * y + face[k] * z);
  const vert = (p, n, uv) => ({ p: turn(p).map((x, k) => centre[k] + r * x), n: norm(turn(n)), uv });
  const strip = (a, b) => a.forEach((_, k) => {
    const j = (k + 1) % a.length;
    for (const t of [[a[k], b[k], b[j]], [a[k], b[j], a[j]]]) if (t[0] !== t[2] && t[1] !== t[2] && t[0] !== t[1]) out.push(mirrored ? [t[0], t[2], t[1]] : t);
  });
  const ring = (f) => Array.from({ length: sides }, (_, k) => f((k / sides) * 2 * Math.PI));
  const polar = (th, ph) => [Math.sin(th) * Math.cos(ph), Math.sin(th) * Math.sin(ph), Math.cos(th)];

  const base = body.filter((t) => cellOf(t) === skin).flat().reduce((m, v) => { const d = len(sub(v.p, centre)); return d < m.d ? { d, uv: v.uv } : m; }, { d: Infinity }).uv;
  const tint = (band, y) => {
    if (band !== 'coat') return uvOf(band, y);
    const row = Math.floor(base[1] * 4), now = base[1] * 4 - row, tone = spec.tone ?? (now > 0.35 ? -0.16 : 0.14);
    return [base[0], (row + Math.min(0.95, Math.max(0.04, now + tone - 0.04 * y))) / 4];
  };
  if (look.ball) {
    const rings = (light ? [0, 0.5, 1] : [0, 0.33, 0.67, 1]).map((a) => ring((ph) => { const q = polar(a * (light ? 0.47 : 0.55) * Math.PI, ph); return vert(q, q, uvOf(look.ball, q[1])); }));
    rings[0].fill(rings[0][0]);
    rings.slice(1).forEach((b, k) => strip(rings[k], b));
  }
  const over = (tris, x, y) => Math.max(...crossings(tris, turn([x, y, 3]).map((v, k) => centre[k] + r * v), face.map((v) => -v)).map((q) => 3 - q.t / r));
  if (look.bulge) {
    const [[rimBand, wide], [band, size], rise] = look.bulge, half = rise / 2;
    const on = (scale, z, lean, colour) => ring((ph) => { const x = Math.cos(ph) * scale, y = Math.sin(ph) * scale; return vert([x, y, over(body, x, y) + z], [x * lean, y * lean, 1], uvOf(colour, y / wide)); });
    const hub = vert([0, 0, over(body, 0, 0) + rise], [0, 0, 1], uvOf(band, 0));
    strip(on(size, half, 0.7, band).map(() => hub), on(size, half, 0.7, band));
    strip(on(size, half, 0.7, rimBand), on(wide, -0.04, 1.1, rimBand));
  }
  const ground = look.ball || look.bulge ? [...out] : body, topAt = (x, y) => over(ground, x, y);
  const local = ground.map((tri) => {
    const q = tri.map((v) => { const d = sub(v.p, centre).map((x) => x / r); return [dot(d, fore), dot(d, up), dot(d, face)]; });
    return { q, n: tri.map((v) => v.n), area: (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]) };
  }).filter(({ q, area }) => (mirrored ? -area : area) > 1e-6 && q.some((v) => Math.hypot(v[0], v[1]) < 40));
  const drape = (line, lift, colour) => local.flatMap(({ q, n, area }) => {
    const weigh = ([x, y]) => [1, 2, 0].map((k) => { const a = q[k], b = q[(k + 1) % 3]; return ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / area; });
    let poly = line;
    for (let k = 0; k < 3 && poly.length; k++) {
      poly = poly.flatMap((a, j) => {
        const b = poly[(j + 1) % poly.length], da = weigh(a)[k], db = weigh(b)[k], cross = da >= 0 !== db >= 0;
        return [...(da >= 0 ? [a] : []), ...(cross ? [a.map((x, m) => x + ((b[m] - x) * da) / (da - db))] : [])];
      });
    }
    poly = poly.filter((a, j) => { const b = poly[(j + 1) % poly.length]; return Math.hypot(a[0] - b[0], a[1] - b[1]) > 0.002; });
    if (poly.length < 3) return [];
    const depth = (a) => weigh(a).reduce((s, w, k) => s + w * q[k][2], 0), mid = [0, 1].map((m) => poly.reduce((s, a) => s + a[m], 0) / poly.length);
    if (Math.abs(depth(mid) - topAt(...mid)) > 0.02) return [];
    const corner = poly.map((a) => ({ p: turn([...a, depth(a) + lift]).map((x, k) => centre[k] + r * x), n: norm([0, 1, 2].map((m) => weigh(a).reduce((s, w, k) => s + w * n[k][m], 0))), uv: colour(a[1]) }));
    return corner.slice(2).map((v, k) => (mirrored ? [corner[0], v, corner[k + 1]] : [corner[0], corner[k + 1], v]));
  });
  look.layers.forEach(([shape, band, ...size], i) => {
    const line = SHAPES[shape](sides, ...size), high = Math.max(...line.map((q) => Math.abs(q[1])));
    out.push(...drape(line, Math.max(LIFT, THIN / r) * (i + 1), (y) => tint(band, y / high)));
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
    const edge = 1.13, steps = light ? [0, 0.35, 1] : [0, 0.2, 0.6, 1];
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
