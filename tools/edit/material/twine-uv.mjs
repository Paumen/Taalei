import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor, sub, dot, cross, len, norm } from '../../../catalog/tools/glb.mjs';
import { repack, fixBounds, editablePrimitives, primitiveMatrix, welder, vertexAdder, edgeKey } from '../mesh-edit.mjs';

const HELP = `twine-uv.mjs [--dry] [--all] <workfile.glb> [...]

Lays the stripes of the twine band over rope parts that show one flat tone. A
piece is a run of twine triangles joined on shared positions; pieces that show
stripes already are left alone unless --all is given. Shape, normals and other
bands stay as they are; vertices are split where the stripes need it.

A piece is read as one of three shapes. A wrap goes around something, or closes
on itself: its strand runs around the piece's own axis. A strand runs from one
end to the other, straight or bent. Panels are strands that fork and
scraps of a few triangles, striped per
flat side along its longest direction. Three stripes go around a strand, and the
stripes run along it at the same slope. A long face stretches them, as it can
hold no more than one tile. End caps without a middle point get one tone.
--dry prints the pieces and writes nothing. Check with node lint/twine.mjs.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BANDS = JSON.parse(readFileSync(resolve(ROOT, 'lint', 'materials.json'), 'utf8')).bands;
const { cols, rows } = JSON.parse(readFileSync(resolve(ROOT, 'lint', 'variables.json'), 'utf8')).golden.atlas;
const CELL = BANDS.twine.split(',').map(Number);
const AROUND = 3;
const ACROSS_TILE = 4;
const ALONG_TILE = 16;
const EDGE = 0.03;
const MAX_ALONG = (1 - 2 * EDGE) * ALONG_TILE - 1;
const FLAT = 0.01;
const CAP = 0.85;
const CAP_UV = [0.5, 0.5];

const mid = (points) => [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
const range = (values) => Math.max(...values) - Math.min(...values);
const turn = (a) => a - Math.round(a);

function axesOf(points) {
  const c = mid(points);
  const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => points.reduce((s, p) => s + (p[i] - c[i]) * (p[j] - c[j]), 0)));
  const axes = [];
  for (let k = 0; k < 2; k++) {
    let v = norm([0.61, 0.53, 0.59]);
    for (let it = 0; it < 300; it++) {
      let w = m.map((r) => dot(r, v));
      for (const a of axes) w = sub(w, a.map((x) => x * dot(a, w)));
      if (len(w) < 1e-15) break;
      v = norm(w);
    }
    axes.push(v);
  }
  axes.push(norm(cross(axes[0], axes[1])));
  return axes;
}

function readWrap(points) {
  for (const axis of axesOf(points).reverse()) {
    const x = norm(cross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const y = cross(axis, x);
    const flat = points.map((p) => [dot(p, x), dot(p, y), dot(p, axis)]);
    const c = [0, 1].map((k) => (Math.max(...flat.map((f) => f[k])) + Math.min(...flat.map((f) => f[k]))) / 2);
    const polar = flat.map(([a, b, h], i) => ({ i, r: Math.hypot(a - c[0], b - c[1]), t: Math.atan2(b - c[1], a - c[0]) / (2 * Math.PI), h }));
    const far = Math.max(...polar.map((p) => p.r));
    const rim = polar.filter((p) => p.r > 0.15 * far);
    const high = range(polar.map((p) => p.h));
    if (Math.min(...rim.map((p) => p.r)) < 0.35 * far || high > 1.6 * far) continue;
    const spots = [];
    for (const p of [...rim].sort((a, b) => a.t - b.t)) {
      const last = spots.at(-1);
      if (last && p.t - last.t0 < 0.02) last.all.push(p);
      else spots.push({ t0: p.t, all: [p] });
    }
    if (spots.length > 1 && spots[0].t0 + 1 - spots.at(-1).t0 < 0.02) spots[0].all.push(...spots.pop().all.map((p) => ({ ...p, t: p.t - 1 })));
    if (spots.length < 4) continue;
    for (const s of spots) {
      s.t = s.all.reduce((a, p) => a + p.t, 0) / s.all.length;
      s.r = (Math.max(...s.all.map((p) => p.r)) + Math.min(...s.all.map((p) => p.r))) / 2;
      s.h = (Math.max(...s.all.map((p) => p.h)) + Math.min(...s.all.map((p) => p.h))) / 2;
      s.x = [s.r * Math.cos(2 * Math.PI * s.t), s.r * Math.sin(2 * Math.PI * s.t), s.h];
    }
    const gap = Math.max(...spots.map((s, i) => (i + 1 < spots.length ? spots[i + 1].t : spots[0].t + 1) - s.t));
    const slim = high > 0 && high < 0.55 * Math.min(range(flat.map((f) => f[0])), range(flat.map((f) => f[1])));
    if (gap > (slim ? 0.4 : 0.27)) continue;
    let run = 0;
    spots.forEach((s, i) => { s.run = run; run += len(sub(spots[(i + 1) % spots.length].x, s.x)); });
    const at = (t) => {
      let i = spots.length - 1;
      while (i > 0 && spots[i].t > t + 1e-9) i--;
      const from = spots[i].t > t + 1e-9 ? { ...spots.at(-1), t: spots.at(-1).t - 1, run: spots.at(-1).run - run } : spots[i];
      const to = from === spots[i] ? (spots[i + 1] ?? { ...spots[0], t: spots[0].t + 1, run }) : spots[0];
      const f = (t - from.t) / (to.t - from.t || 1);
      return { run: from.run + f * (to.run - from.run), r: from.r + f * (to.r - from.r), h: from.h + f * (to.h - from.h) };
    };
    const thick = Math.max(...spots.map((s) => range(s.all.map((p) => p.h))));
    const deep = Math.max(...spots.map((s) => range(s.all.map((p) => p.r))));
    const round = deep > 0.2 * thick && spots.every((s) => s.all.length > 2);
    const outline = new Map();
    const girths = !round ? [] : spots.map((s) => {
      const ring = s.all.map((p) => ({ p, a: Math.atan2(p.h - s.h, p.r - s.r), x: [p.r - s.r, p.h - s.h, 0] })).sort((a, b) => a.a - b.a);
      let girth = 0;
      ring.forEach((q, i) => { q.run = girth; girth += len(sub(ring[(i + 1) % ring.length].x, q.x)); });
      const up = ring.findIndex((q) => q.a >= 0);
      const [low, top] = up > 0 ? [ring[up - 1], ring[up]] : [ring[0], ring[0]];
      const zero = low.run + (top.run - low.run) * (low.a / (low.a - top.a || 1));
      ring.forEach((q) => outline.set(q.p.i, (AROUND * turn((q.run - zero) / girth))));
      return girth;
    });
    const pitch = round ? girths.reduce((a, b) => a + b, 0) / girths.length / AROUND : thick * (Math.PI / AROUND);
    const count = Math.max(6, Math.round(run / pitch));
    return {
      shape: 'wrap',
      size: `around ${run.toFixed(3)} thick ${thick.toFixed(3)} stripes ${count}`,
      loop: count,
      cap: (n, corners) => Math.abs(dot(n, axis)) > CAP && !round && !corners.some((i) => polar[i].r <= 0.15 * far),
      hub: (i) => polar[i].r <= 0.15 * far,
      coords: polar.map((p) => {
        const s = at(p.t);
        return {
          along: (s.run / run) * count,
          around: round ? outline.get(p.i) ?? 0 : (p.h + far - p.r) / pitch,
        };
      }),
      ring: round ? AROUND : 0,
    };
  }
  return null;
}

function readStrand(points, tris) {
  const next = points.map(() => new Set());
  const uses = new Map();
  for (const t of tris) for (let e = 0; e < 3; e++) {
    const [a, b] = [t[e], t[(e + 1) % 3]];
    next[a].add(b); next[b].add(a);
    uses.set(edgeKey(a, b), (uses.get(edgeKey(a, b)) ?? 0) + 1);
  }
  const reach = (from) => {
    const dist = new Array(points.length).fill(Infinity);
    from.forEach((i) => { dist[i] = 0; });
    const open = new Set(from);
    while (open.size) {
      let best = -1;
      for (const i of open) if (best < 0 || dist[i] < dist[best]) best = i;
      open.delete(best);
      for (const j of next[best]) {
        const d = dist[best] + len(sub(points[j], points[best]));
        if (d < dist[j] - 1e-12) { dist[j] = d; open.add(j); }
      }
    }
    return dist;
  };
  const farthest = (dist) => dist.indexOf(Math.max(...dist));
  const end = farthest(reach([farthest(reach([0]))]));
  const normals = tris.map(([a, b, c]) => norm(cross(sub(points[b], points[a]), sub(points[c], points[a]))));
  const seeds = new Set([end]);
  const caps = tris.map((t, i) => i).filter((i) => tris[i].includes(end));
  const grow = (n) => {
    const out = new Set([end]);
    let more = true;
    while (more) {
      more = false;
      tris.forEach((t, i) => {
        if (dot(normals[i], n) > 0.98 && t.some((v) => out.has(v)) && t.some((v) => !out.has(v))) { t.forEach((v) => out.add(v)); more = true; }
      });
    }
    return out;
  };
  const rim = new Set([end]);
  const edges = [...uses].filter(([, n]) => n === 1).map(([k]) => k.split(',').map(Number));
  for (let more = true; more;) {
    more = false;
    for (const [a, b] of edges) if (rim.has(a) !== rim.has(b)) { rim.add(a); rim.add(b); more = true; }
  }
  const total = Math.max(...reach([end]));
  const wide = (set) => { const all = [...set].map((i) => points[i]); return Math.max(...all.map((p) => len(sub(p, points[end])))); };
  const options = caps.map((i) => grow(normals[i]));
  if (rim.size > 2) options.push(rim);
  const pick = options.filter((o) => o.size > 2 && wide(o) < 0.3 * total).sort((a, b) => wide(a) - wide(b))[0];
  if (pick) pick.forEach((i) => seeds.add(i));

  const layer = new Array(points.length).fill(-1);
  const layers = [[...seeds]];
  layers[0].forEach((i) => { layer[i] = 0; });
  for (;;) {
    const more = new Set();
    for (const i of layers.at(-1)) for (const j of next[i]) if (layer[j] < 0) more.add(j);
    if (!more.size) break;
    more.forEach((j) => { layer[j] = layers.length; });
    layers.push([...more]);
  }
  while (layers.length > 2 && layers.at(-1).length < 3) {
    const tail = layers.pop();
    tail.forEach((i) => { layer[i] = layers.length - 1; });
    layers.at(-1).push(...tail);
  }
  const centres = layers.map((l) => mid(l.map((i) => points[i])));
  const tangents = centres.map((c, i) => {
    const a = i ? norm(sub(c, centres[i - 1])) : null;
    const b = i + 1 < centres.length ? norm(sub(centres[i + 1], c)) : null;
    return a && b ? norm([0, 1, 2].map((k) => a[k] + b[k])) : a ?? b ?? [0, 1, 0];
  });
  let x = norm(cross(tangents[0], Math.abs(tangents[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  let run = 0;
  const coords = [];
  const radii = [];
  layers.forEach((l, k) => {
    const t = tangents[k];
    x = norm(sub(x, t.map((v) => v * dot(t, x))));
    const y = cross(t, x);
    if (k) run += len(sub(centres[k], centres[k - 1]));
    for (const i of l) {
      const d = sub(points[i], centres[k]);
      const [a, b] = [dot(d, x), dot(d, y)];
      radii.push(Math.hypot(a, b));
      coords[i] = { along: run, around: (AROUND * Math.atan2(b, a)) / (2 * Math.PI) };
    }
  });
  const radius = [...radii].sort((a, b) => a - b)[radii.length >> 1] || 1e-6;
  const pitch = (2 * Math.PI * radius) / AROUND;
  for (const c of coords) c.along /= pitch;
  return {
    shape: 'strand',
    size: `long ${run.toFixed(3)} radius ${radius.toFixed(4)} rings ${layers.map((l) => l.length).join(' ').slice(0, 60)}`,
    loop: 0,
    forked: [...uses.values()].some((n) => n > 2),
    even: layers.length > 7 && layers.slice(1, -1).every((l) => l.length === layers[1].length),
    ring: AROUND,
    cap: (n, corners) => corners.every((i) => layer[i] === layer[corners[0]]) && Math.abs(dot(n, tangents[layer[corners[0]]])) > CAP,
    coords,
  };
}

function readPanels(points, tris) {
  const normals = tris.map(([a, b, c]) => norm(cross(sub(points[b], points[a]), sub(points[c], points[a]))));
  const group = tris.map((_, i) => i);
  for (let more = true; more;) {
    more = false;
    tris.forEach((a, i) => tris.forEach((b, j) => {
      if (group[i] <= group[j] || a.filter((v) => b.includes(v)).length < 2 || dot(normals[i], normals[j]) < 0.98) return;
      group[i] = group[j];
      more = true;
    }));
  }
  const faces = [];
  for (const g of new Set(group)) {
    const own = tris.map((_, i) => i).filter((i) => group[i] === g);
    const spots = [...new Set(own.flatMap((i) => tris[i]))].map((i) => points[i]);
    const [first] = axesOf(spots);
    const lead = first.reduce((a, b) => (Math.abs(b) > Math.abs(a) + 1e-6 ? b : a), 0);
    const along = first.map((v) => (lead < 0 ? -v : v));
    const side = norm(cross(normals[own[0]], along));
    const pitch = (4 * range(spots.map((p) => dot(p, side)))) / AROUND;
    for (const i of own) faces[i] = tris[i].map((v) => ({ along: dot(points[v], along) / pitch, around: dot(points[v], side) / pitch }));
  }
  return { shape: 'panels', size: `${new Set(group).size} flat sides`, loop: 0, ring: 0, cap: () => false, faces };
}

function place(piece, tris, points) {
  const spans = [];
  const faces = tris.map((t, f) => {
    const n = norm(cross(sub(points[t[1]], points[t[0]]), sub(points[t[2]], points[t[0]])));
    if (piece.cap(n, t)) return null;
    const c = piece.faces?.[f] ?? t.map((i) => piece.coords[i]);
    if (piece.hub && t.filter(piece.hub).length === 1) {
      const h = t.findIndex(piece.hub);
      const [a, b] = [c[(h + 1) % 3], c[(h + 2) % 3]];
      c[h] = { ...c[h], along: a.along + (turn((b.along - a.along) / piece.loop) * piece.loop) / 2 };
    }
    const along = c.map((p) => (piece.loop ? c[0].along + turn((p.along - c[0].along) / piece.loop) * piece.loop : p.along));
    const around = c.map((p) => (piece.ring ? c[0].around + turn((p.around - c[0].around) / piece.ring) * piece.ring : p.around));
    spans.push(range(along));
    return { along, around };
  });
  const most = Math.max(...spans, 0);
  const squeeze = most > MAX_ALONG ? MAX_ALONG / most : 1;
  const reachAround = (1 - 2 * EDGE) * ACROSS_TILE;
  const used = new Map();
  const uvs = faces.map((f, k) => {
    if (!f) return [CAP_UV, CAP_UV, CAP_UV];
    const v = f.along.map((a) => (a * squeeze) / ALONG_TILE);
    const base = Math.floor(Math.min(...f.around));
    const u = f.around.map((a) => Math.min(reachAround, a - base) / ACROSS_TILE);
    const shifts = (values, step) => {
      const out = [];
      const low = Math.min(...values), high = Math.max(...values);
      for (let s = Math.ceil((EDGE - low) / step - 1e-9); low + s * step >= EDGE - 1e-9 && high + s * step <= 1 - EDGE + 1e-9; s++) out.push(s * step);
      if (!out.length) out.push(EDGE - low);
      return out;
    };
    let best = null;
    for (const du of shifts(u, 1 / ACROSS_TILE)) for (const dv of shifts(v, 1 / ALONG_TILE)) {
      const uv = u.map((a, i) => [a + du, v[i] + dv]);
      const score = uv.filter(([a, b], i) => used.get(tris[k][i])?.has(`${a.toFixed(4)},${b.toFixed(4)}`)).length;
      if (!best || score > best.score) best = { uv, score };
    }
    best.uv.forEach(([a, b], i) => {
      if (!used.has(tris[k][i])) used.set(tris[k][i], new Set());
      used.get(tris[k][i]).add(`${a.toFixed(4)},${b.toFixed(4)}`);
    });
    return best.uv;
  });
  return { uvs, squeeze };
}

function stripe(file, { dry, all }) {
  const glb = readGlb(file);
  const replaced = new Map();
  const writes = [];
  let changed = 0;
  let extra = 0;
  const prims = glb.json.meshes.flatMap((m) => m.primitives);
  const editable = new Set(editablePrimitives(glb.json));
  for (const prim of prims) {
    if (prim.attributes.TEXCOORD_0 === undefined || prim.indices === undefined) continue;
    const twins = prims.filter((p) => p !== prim && p.attributes.POSITION === prim.attributes.POSITION);
    const shares = twins.length > 0 && !prim.targets && twins.every((p) => !p.targets && JSON.stringify(p.attributes) === JSON.stringify(prim.attributes));
    if (glb.json.accessors[prim.attributes.TEXCOORD_0].componentType !== 5126) throw new Error(`${file}: expects float TEXCOORD_0`);
    const uv = readAccessor(glb, prim.attributes.TEXCOORD_0).data;
    const pos = readAccessor(glb, prim.attributes.POSITION).data;
    const index = [...readAccessor(glb, prim.indices).data];
    const m = primitiveMatrix(glb.json, prim);
    const { weld } = welder(pos);
    const local = new Map();
    const points = [];
    const spot = (i) => {
      const id = weld(i);
      if (!local.has(id)) {
        local.set(id, points.length);
        points.push([0, 1, 2].map((k) => m[k] * pos[3 * i] + m[4 + k] * pos[3 * i + 1] + m[8 + k] * pos[3 * i + 2] + m[12 + k]));
      }
      return local.get(id);
    };
    const own = [];
    for (let t = 0; t < index.length; t += 3) {
      const c = [index[t], index[t + 1], index[t + 2]];
      const u = c.map((i) => uv[2 * i] * cols - CELL[0]);
      const v = c.map((i) => uv[2 * i + 1] * rows - CELL[1]);
      const inside = [u, v].every((s) => (s[0] + s[1] + s[2]) / 3 >= 0 && (s[0] + s[1] + s[2]) / 3 < 1);
      if (inside) own.push({ t, spots: c.map(spot), flat: range(u) < FLAT && range(v) < FLAT });
    }
    const root = points.map((_, i) => i);
    const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
    for (const { spots: [a, b, c] } of own) { root[find(a)] = find(b); root[find(b)] = find(c); }
    const pieces = new Map();
    for (const o of own) {
      const key = find(o.spots[0]);
      if (!pieces.has(key)) pieces.set(key, []);
      pieces.get(key).push(o);
    }
    const adder = vertexAdder(glb, prim);
    const owner = new Map();
    const others = new Set();
    const free = new Set();
    const todo = [...pieces.values()].filter((p) => all || p.filter((o) => o.flat).length > 0.6 * p.length);
    if (!todo.length) continue;
    if (!editable.has(prim) && !shares) throw new Error(`${file}: twine sits in data shared with another part`);
    for (const p of twins) for (const i of readAccessor(glb, p.indices).data) others.add(i);
    const mine = new Set(todo.flat().map((o) => o.t));
    for (let t = 0; t < index.length; t += 3) if (!mine.has(t)) for (let k = 0; k < 3; k++) others.add(index[t + k]);
    const set = new Map();
    for (const piece of todo) {
      const ids = [...new Set(piece.flatMap((o) => o.spots))];
      const at = new Map(ids.map((id, i) => [id, i]));
      const own = ids.map((id) => points[id]);
      const tris = piece.map((o) => o.spots.map((s) => at.get(s)));
      const solid = tris.map((t, i) => i).filter((i) => new Set(tris[i]).size === 3);
      const strand = readStrand(own, solid.map((i) => tris[i]));
      const shape = strand.forked || tris.length < 6 ? readPanels(own, tris) : strand.even ? strand : readWrap(own) ?? strand;
      const { uvs, squeeze } = place(shape, tris, own);
      if (!uvs.flat(2).every((x) => x >= 0 && x <= 1)) throw new Error(`${file}: a stripe falls outside its band`);
      console.log(`  ${shape.shape}  ${tris.length} tris  ${shape.size}${squeeze < 1 ? `  stretched ×${(1 / squeeze).toFixed(1)}` : ''}`);
      piece.forEach(({ t }, f) => {
        for (let k = 0; k < 3; k++) {
          const from = index[t + k];
          const value = [(CELL[0] + uvs[f][k][0]) / cols, (CELL[1] + uvs[f][k][1]) / rows];
          const key = `${from}|${value.map((x) => x.toFixed(6)).join()}`;
          if (!owner.has(key)) {
            if (!others.has(from) && !free.has(from)) {
              free.add(from);
              set.set(from, value);
              owner.set(key, from);
            } else {
              owner.set(key, adder.add(from, { TEXCOORD_0: value }));
              extra++;
            }
          }
          index[t + k] = owner.get(key);
        }
      });
      changed++;
    }
    if (writes.some((w) => w.twins.includes(prim))) throw new Error(`${file}: twine in two parts that share their points`);
    writes.push({ twins, prim, adder, index, uv, set });
  }
  for (const { prim, adder, index, uv, set } of writes) {
    adder.commit(index, replaced);
    const key = prim.attributes.TEXCOORD_0;
    if (!replaced.has(key)) replaced.set(key, Buffer.from(Float32Array.from(uv).buffer));
    const bytes = replaced.get(key);
    for (const [i, value] of set) value.forEach((x, k) => bytes.writeFloatLE(x, 8 * i + 4 * k));
  }
  console.log(`${file}: ${changed} pieces, ${extra} vertices added`);
  if (dry || !changed) return;
  repack(glb, replaced);
  fixBounds(glb);
  writeGlb(file, glb.json, glb.bin, writeFileSync);
}

const args = process.argv.slice(2);
if (!args.length || args.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}
const files = args.filter((a) => !a.startsWith('--'));
for (const file of files) stripe(file, { dry: args.includes('--dry'), all: args.includes('--all') });
