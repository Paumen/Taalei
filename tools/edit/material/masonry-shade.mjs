import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cutAlong } from './plank-cut.mjs';
import { readGlb, writeGlb, readAccessor, worldMatrices, sub, cross, dot, norm } from '../../../catalog/tools/glb.mjs';
import { repack, fixBounds, editablePrimitives, primitiveMatrix, vertexAdder, buildTree, hitBox, hitTriangle } from '../mesh-edit.mjs';

const HELP = `masonry-shade.mjs [--style shade] [options] <workfile.glb> [...]
masonry-shade.mjs --style tone [options] <workfile.glb> [...]

--style shade (the default) shades the stone faces of masonry models from scratch. Each face corner gets
a tone in its band (0 light, 1 dark):

  facing   each face first gets a tone by the way it points: up lightest
           (--up), down darkest (--down), sides in the middle (--side), faces
           tilted between these in between
  height   that tone is nudged by height in the model: darker near the
           bottom, lighter near the top (--height, the full spread)
  sides    on sides only, the nudged tone is the middle of a gradient over
           its own piece, dark at the foot to light at the head (--side-fade);
           sides turned to the light a little lighter (--sun)
  recess   a flat face sitting in a recess goes darker as a whole (--cover):
           rays along the face look for walls on both opposite sides, at
           growing distances in front of it; how deep it stays enclosed,
           against how wide the opening is (--ratio), sets how dark, so a
           shallow rim around a big wall barely counts
  shadow   a wall under a ledge, collar, hood or eave is darkest (--shadow)
           right under it and fades to nothing over --shadow-len times the
           rim: the overhang's own thickness, or how far it sticks out if less; only under a level overhang; the wall is cut where the fade ends, one cut
           per wall plane, so its triangles line up

Options (defaults are the knob page values, tuned on https://claude.ai/artifact/Co1YCyQPwHd2e1xrNyDbLQ;
retune there, the saved values are in its db collection knobs, doc current):
  --bands <a,b>        bands to shade, default taupe,taupe-dark
  --up <t>             0        --side <t>        0.5      --down <t>  1
  --height <t>         0.3      --side-fade <t>   0.25     --sun <t>   0.1
  --cover <t>          0.4      --reach <f>       0.3 of the model size
  --ratio <f>          3: darkness grows with depth over width
  --shallow <f>        0.3: enclosure below this counts as none; walls look
                       only sideways, overhangs above are the shadow's job
  --shadow <t>         0.4      --shadow-len <f>  3
  --shadow-cap <f>     0.25: a shadow covers at most this share of the wall below it
  --shadow-reach <f>   0.4 of the model size, how far up an overhang is looked for
  --short-piece <f>    0.15 of the model height: shorter pieces (caps, bands, ledges)
                       keep the base tone on their sides, no fade from a dark foot
  --keep-mean <f>      shift the stone this share of the way back to its old average tone
  --bricks 1           tone by brick instead, like planks: a brick is stone sharing
                       corners with the same colour, or faces meeting at an outward
                       fold of at least --brick-fold. Each brick gets a tone over
                       --min-band..--max-band by --brick-pick, seeded by file name:
                       wash: a soft pattern over the model at the brick's centre
                       plus a small random nudge; random: any tone; few: one of
                       four. On it a gradient from its foot (dark) to its head
                       (light), a sixth of the range less --brick-gap. Its end and bottom
                       faces take its darkest value. Sides --brick-side darker
                       than tops, undersides twice that. No other shading
  --brick-parts 1      a brick is a piece whose triangles share corner positions, nothing else
  --brick-edges 1      join faces only across edges (outward folds, or --brick-flat), not
                       shared corners, so grooves part bricks
  --brick-flat <deg>   0: faces sharing an edge and turned less than this apart are one brick,
                       for bricks whose triangles share no corners
  --brick-fold <deg>   5        --brick-gap <t>   0.02      --brick-side <t>  0.03
  --brick-pick <m>     wash, random or few (wash); none: every brick shaded alone
                       by the masonry shading, heights taken within the brick,
                       each brick darker at random by up to --brick-tones
  --brick-tones <t>    0
  --brick-stones <l>   foot:head:top:bottom,... band tones per stone; each brick takes
                       one stone, shuffled, each used about equally: sides run from
                       foot to head, faces up take top, faces down bottom. In OKLCH
                       lightness, added on top: --stone-sun (sides to the sun
                       lighter), --stone-seam (small faces at a brick's edge darker, not tops), --stone-height
                       (darker toward the model's foot), --stone-recess (the brick's average
                       recess, so the whole brick darkens) and
                       --stone-shadow (need --cover and --shadow above 0)
  --stone-tilt <f>     0.5: how far up or down a face points to take top or bottom
  --stone-dent <f>     0: faces up or down smaller than this share of the brick's largest
                       face (dents, chips) take the side gradient instead
  --brick-width <t>    0: with none, each brick's shading squeezed into a slice this
                       wide, placed at random over --min-band..--max-band
  --brick-grad <f>     1: share of the gradient, 0 for one flat tone per brick
  --min-band <t>       0.06     --max-band <t>    0.94
  --brick-debug 1      write each brick in a loud colour instead of its tone;
                       2: one loud colour per sixth of the range, or per stone of
                       --brick-stones, lightest first:
                       sienna, moss, ivory, amber, azure, hunter, terracotta;
                       3: as 1, and lists each brick's number and world bounds
  --min <t> --max <t>  0.03 1
  --flat 1             give the stone flat faces, for models with smooth normals
  --spec <spec.mjs>    names stones by hand, like plank-tone's: its default export gets
                       each stone triangle as { c (centre), n (normal), lo, hi (bounds of
                       the brick the brick finder put it in, after any cut) } and returns a
                       stone key, or null to leave it to the brick finder; triangles
                       with one key make one brick. Optional cut({ c, band }) returns
                       planes [[normal, offset], ...] that split triangles first, to
                       part stones fused into one piece (the file is cut in place,
                       or its copy with --out); joint({ c }) true marks a triangle as
                       mortar between cut stones: the brick's foot tone plus --stone-joint;
                       stone({ c, lo, hi }) returns a --brick-stones index for the brick, or null
  --stone-joint <l>    0.08 OKLCH lightness darker for joint triangles
  --into <band>        write all shaded stone into this band, e.g. taupe
  --out <dir>          write copies there (kit/name.glb, with the colour map) instead of in place

--style tone gives each flat stone face of one band (default taupe) one tone.
Faces looking up sit in --top, sides in --side, faces looking down in --under,
each lighter the higher the stone sits in the model. Each flat face keeps its
own tone: where two faces share a point, the point is doubled.
Recess: from each face, rays go out over its half of the sky; the share that
hits the model within --reach of the model's size is how closed in it is.
From --open on, the face moves toward --deep, fully at --shut.
Parts: separate pieces of the stone mesh with at least --big of the stone's
surface. Each part's original tone is taken against the model's own trend of
tone by facing and height. Two parts whose tones differ by --mark or more keep
a difference: the one that was lighter stays lighter by at least --apart, by
moving the smaller part as a whole.
Sections: side faces joined to each other without a top or underside between
them. Each runs its own gradient of --piece in v, light at its top, on top of
the whole model's.

  --bands <a>      taupe; one band
  --top <a,b>      0.05,0.25
  --side <a,b>     0.25,0.75
  --under <a,b>    0.75,0.95
  --deep <a,b>     0.75,0.95
  --reach <f>      0.2
  --open <f>       0.35
  --shut <f>       0.75
  --big <f>        0.05
  --mark <f>       0.02   OKLCH lightness
  --apart <f>      0.03   OKLCH lightness
  --piece <f>      0.2
  --dry            print only`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const LANES = JSON.parse(readFileSync(resolve(ROOT, 'lint', 'materials.json'), 'utf8')).bands;

const args = process.argv.slice(2);
if (!args.length || args.includes('--help')) { console.log(HELP); process.exit(0); }
const at = args.indexOf('--style');
const style = at < 0 ? 'shade' : args.splice(at, 2)[1];
const OPTIONS = {
  shade: { bands: 'taupe,taupe-dark', up: 0, side: 0.5, down: 1, height: 0.3, sideFade: 0.25, sun: 0.1, cover: 0.4, reach: 0.3, ratio: 3, shallow: 0.3, shadowReach: 0.4, shadowLen: 3, shadowCap: 0.25, shadow: 0.4, keepMean: 0, flat: 0, dump: null, shortPiece: 0.15, min: 0.03, max: 1, bricks: 0, brickFold: 5, brickFlat: 0, brickParts: 0, brickEdges: 0, brickGap: 0.02, brickGrad: 1, brickPick: 'wash', brickTones: 0, brickWidth: 0, brickStones: '', stoneTilt: 0.5, stoneDent: 0, stoneSun: 0, stoneSeam: 0, stoneJoint: 0.08, stoneHeight: 0, stoneRecess: 0, stoneShadow: 0, brickSide: 0.03, minBand: 0.06, maxBand: 0.94, brickDebug: 0, into: null, spec: null, out: null },
  tone: { bands: 'taupe', top: [0.05, 0.25], side: [0.25, 0.75], under: [0.75, 0.95], deep: [0.75, 0.95], reach: [0.2], open: [0.35], shut: [0.75], big: [0.05], mark: [0.02], apart: [0.03], piece: [0.2], dry: false },
};
const opt = OPTIONS[style];
if (!opt) throw new Error(`no such style: ${style}`);
const files = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('--')) {
    const k = a.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase());
    if (!(k in opt)) throw new Error(`unknown option ${a}`);
    if (opt[k] === false) opt[k] = true;
    else if (Array.isArray(opt[k])) opt[k] = args[++i].split(',').map(Number);
    else opt[k] = typeof opt[k] === 'number' ? Number(args[++i]) : args[++i];
  } else files.push(a);
}

const L_SPAN = 0.262;
const stones = opt.brickStones ? opt.brickStones.split(',').map((q) => q.split(':').map(Number)) : [];
const bandCells = new Set(opt.bands.split(',').map((b) => {
  if (!LANES[b]) throw new Error(`unknown band ${b}`);
  return LANES[b];
}));
if (style === 'tone' && bandCells.size > 1) throw new Error('--style tone takes one band');
const ROUND = Math.PI / 9;
const SUN = (() => { const s = [-0.5, 0, 0.87]; const l = Math.hypot(...s); return s.map((x) => x / l); })();
const COMPONENT = { 5120: [1, 'Int8'], 5121: [1, 'UInt8'], 5122: [2, 'Int16LE'], 5123: [2, 'UInt16LE'], 5125: [4, 'UInt32LE'], 5126: [4, 'FloatLE'] };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

const apply = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);

function hit(o, d, [a, b, c]) {
  const e1 = sub(b, a), e2 = sub(c, a);
  const p = cross(d, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-12) return Infinity;
  const inv = 1 / det;
  const s = sub(o, a);
  const u = dot(s, p) * inv;
  if (u < 0 || u > 1) return Infinity;
  const q = cross(s, e1);
  const v = dot(d, q) * inv;
  if (v < 0 || u + v > 1) return Infinity;
  const t = dot(e2, q) * inv;
  return t > 0 ? t : Infinity;
}

function grid(tris, size) {
  const cell = size / 24;
  const map = new Map();
  tris.forEach((t, ti) => {
    const lo = [0, 1, 2].map((k) => Math.floor(Math.min(t[0][k], t[1][k], t[2][k]) / cell));
    const hi = [0, 1, 2].map((k) => Math.floor(Math.max(t[0][k], t[1][k], t[2][k]) / cell));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) {
      const k = `${x},${y},${z}`;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(ti);
    }
  });
  const dist = (o, d, near, far) => {
    const seen = new Set();
    let best = Infinity;
    for (let s = 0; s <= far + cell; s += cell * 0.5) {
      if (s > best + cell) break;
      const k = [0, 1, 2].map((j) => Math.floor((o[j] + d[j] * s) / cell)).join(',');
      for (const ti of map.get(k) ?? []) {
        if (seen.has(ti)) continue;
        seen.add(ti);
        const t = hit(o, d, tris[ti]);
        if (t > near && t < far && t < best) best = t;
      }
    }
    return best;
  };
  const cast = (o, d, near, far) => dist(o, d, near, far) < Infinity;
  cast.dist = dist;
  return cast;
}

const DIRS = Array.from({ length: 48 }, (_, i) => {
  const z = 1 - (i + 0.5) / 48, r = Math.sqrt(1 - z * z), a = i * 2.39996;
  return [r * Math.cos(a), r * Math.sin(a), z];
});
function hemisphere(n) {
  const t = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const x = norm(cross(t, n)), y = cross(n, x);
  return DIRS.map(([a, b, c]) => [0, 1, 2].map((j) => x[j] * a + y[j] * b + n[j] * c));
}

function shade(file) {
  const glb = readGlb(file);
  const { json } = glb;
  const world = worldMatrices(json);
  const items = [];
  (json.nodes ?? []).forEach((node, ni) => {
    if (node.mesh === undefined || !world[ni]) return;
    for (const prim of json.meshes[node.mesh].primitives) {
      if ((prim.mode ?? 4) !== 4 || prim.indices === undefined || prim.attributes.TEXCOORD_0 === undefined) continue;
      if (items.some((it) => it.prim === prim)) continue;
      items.push({ prim, matrix: world[ni] });
    }
  });

  const all = [];
  for (const item of items) {
    const { prim, matrix } = item;
    item.attrs = Object.entries(prim.attributes).map(([name, ai]) => ({ name, ai, ...readAccessor(glb, ai) }));
    item.targets = (prim.targets ?? []).map((t) => Object.entries(t).map(([name, ai]) => ({ name, ai, ...readAccessor(glb, ai) })));
    const pos = item.attrs.find((a) => a.name === 'POSITION').data;
    const uv = item.attrs.find((a) => a.name === 'TEXCOORD_0').data;
    const idx = readAccessor(glb, prim.indices).data;
    item.verts = [];
    for (let i = 0; i < pos.length / 3; i++) item.verts.push({ mix: [[i, 1]], wp: apply(matrix, [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]) });
    item.tris = [];
    for (let t = 0; t < idx.length; t += 3) {
      const c = [idx[t], idx[t + 1], idx[t + 2]];
      const P = c.map((v) => item.verts[v].wp);
      const n = norm(cross(sub(P[1], P[0]), sub(P[2], P[0])));
      const mu = (uv[c[0] * 2] + uv[c[1] * 2] + uv[c[2] * 2]) / 3, mv = (uv[c[0] * 2 + 1] + uv[c[1] * 2 + 1] + uv[c[2] * 2 + 1]) / 3;
      const cell = `${Math.floor(mu * 16)},${Math.floor(mv * 4)}`;
      const stone = bandCells.has(cell);
      item.tris.push({ c, n, cell: stone && opt.into ? LANES[opt.into] : cell, stone, was: mv * 4 - Math.floor(mv * 4) });
      all.push(P);
    }
  }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const P of all) for (const p of P) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  const q = size * 1e-4;
  const pk = (p) => p.map((x) => Math.round(x / q)).join(',');
  for (const item of items) {
    const byV = new Map();
    for (const t of item.tris) for (const v of t.c) { if (!byV.has(v)) byV.set(v, []); byV.get(v).push(t); }
    for (const ts of byV.values()) for (const a of ts) for (const b of ts) { const d = dot(a.n, b.n); if (d < 0.999 && d > Math.cos(Math.PI / 6)) { a.smooth = true; b.smooth = true; } }
  }
  const planeOf = (item, t) => 'p' + t.n.map((x) => Math.round(x * 50)).join(',') + '|' + Math.round(dot(t.n, item.verts[t.c[0]].wp) / (size * 1e-3));
  const facesOf = (list) => {
    const info = list.map(({ item, t }) => {
      const P = t.c.map((v) => item.verts[v].wp);
      return { n: t.n, d: dot(t.n, P[0]), lo: [0, 1, 2].map((j) => Math.min(...P.map((x) => x[j]))), hi: [0, 1, 2].map((j) => Math.max(...P.map((x) => x[j]))) };
    });
    const fr = list.map((_, i) => i);
    const ff = (i) => { while (fr[i] !== i) i = fr[i] = fr[fr[i]]; return i; };
    const eps = size * 0.002;
    const byVert = new Map();
    list.forEach(({ item, t }, i) => {
      if (!byVert.has(item)) byVert.set(item, new Map());
      const bv = byVert.get(item);
      if (!t.smooth) return;
      for (const v of t.c) if (bv.has(v)) fr[ff(i)] = ff(bv.get(v)); else bv.set(v, i);
    });
    const byEdge = new Map();
    list.forEach(({ item, t }, i) => {
      const ks = t.c.map((v) => pk(item.verts[v].wp));
      for (let k = 0; k < 3; k++) {
        const e = [ks[k], ks[(k + 1) % 3]].sort().join('|');
        const o = byEdge.get(e);
        if (o === undefined) byEdge.set(e, i); else if (t.smooth && list[o].t.smooth && dot(list[o].t.n, t.n) > 0.995) fr[ff(i)] = ff(o);
      }
    });
    const cellOf = (x) => Math.floor(x / (size * 0.05));
    const grid2 = new Map();
    info.forEach((f, i) => {
      for (let x = cellOf(f.lo[0] - eps); x <= cellOf(f.hi[0] + eps); x++) for (let y = cellOf(f.lo[1] - eps); y <= cellOf(f.hi[1] + eps); y++) for (let z = cellOf(f.lo[2] - eps); z <= cellOf(f.hi[2] + eps); z++) {
        const k = x + ',' + y + ',' + z;
        if (!grid2.has(k)) grid2.set(k, []);
        grid2.get(k).push(i);
      }
    });
    for (const cell of grid2.values()) for (let a = 0; a < cell.length; a++) for (let b = a + 1; b < cell.length; b++) {
      const A = info[cell[a]], B = info[cell[b]];
      if (!list[cell[a]].t.smooth || !list[cell[b]].t.smooth) continue;
      if (dot(A.n, B.n) < 0.995 || Math.abs(A.d - B.d) > eps) continue;
      if ([0, 1, 2].every((j) => A.lo[j] <= B.hi[j] + eps && B.lo[j] <= A.hi[j] + eps)) fr[ff(cell[a])] = ff(cell[b]);
    }
    return list.map(({ item, t }, i) => (t.smooth ? ff(i) : null));
  };
  const cast = opt.cover > 0 || opt.shadow > 0 ? grid(all, size) : null;



  if (opt.shadow > 0) {
    const UP = [0, 1, 0];
    const under = (p, n) => {
      const h = cast.dist(p.map((x, j) => x + n[j] * size * 0.004), UP, size * 0.002, size * opt.shadowReach);
      if (h === Infinity) return null;
      let depth = 0, tipH = h;
      for (const o of [0.01, 0.02, 0.035, 0.05, 0.075, 0.1, 0.15]) {
        const ho = cast.dist(p.map((x, j) => x + n[j] * size * o), UP, size * 0.002, size * opt.shadowReach);
        if (ho !== Infinity && ho < h + size * 0.02) { depth = o; tipH = ho; } else break;
      }
      if (!depth) return null;
      const top = p[1] + h;
      const o = p.map((x, j) => x + n[j] * size * depth * 0.9);
      o[1] = p[1] + tipH + size * 0.003;
      const thick = cast.dist(o, UP, size * 0.001, size * opt.shadowReach);
      const rim = Math.min(depth * size, thick === Infinity ? depth * size : thick + size * 0.003);
      return { top, len: rim * opt.shadowLen };
    };
    const found = new Map();
    const bottom = new Map();
    const walls0 = [];
    for (const item of items) for (const t of item.tris) if (t.stone && Math.abs(t.n[1]) <= 0.3) walls0.push({ item, t });
    facesOf(walls0).forEach((g, i) => { walls0[i].t.sg = g ?? planeOf(walls0[i].item, walls0[i].t); });
    for (const { item, t } of walls0) {
      const P = t.c.map((v) => item.verts[v].wp);
      const k = t.sg;
      bottom.set(k, Math.min(bottom.get(k) ?? Infinity, ...P.map((q) => q[1])));
      for (const [x, u, w] of [[1 / 3, 1 / 3, 1 / 3], [0.7, 0.15, 0.15], [0.15, 0.7, 0.15], [0.15, 0.15, 0.7]]) {
        const r = under([0, 1, 2].map((j) => P[0][j] * x + P[1][j] * u + P[2][j] * w), t.n);
        if (!r) continue;
        if (!found.has(k)) found.set(k, []);
        found.get(k).push(r);
      }
    }
    const med = (a) => { const s2 = [...a].sort((x, y) => x - y); return s2[Math.floor(s2.length / 2)]; };
    const shade = new Map();
    const cutsOf = new Map();
    for (const [k, list] of found) {
      const top = med(list.map((r) => r.top));
      const near = list.map((r) => r.top).filter((y) => Math.abs(y - top) <= size * 0.05);
      if (Math.max(...near) - Math.min(...near) > size * 0.005) continue;
      const len = Math.min(med(list.map((r) => r.len)), (top - bottom.get(k)) * opt.shadowCap);
      shade.set(k, { top, cut: top - len });
      cutsOf.set(k, [top - len]);
    }
    for (const item of items) {
      const mids = new Map();
      const cutPoint = (i, j, y) => {
        const k = (i < j ? `${i},${j}` : `${j},${i}`) + '@' + y.toFixed(6);
        if (!mids.has(k)) {
          const A = item.verts[i], B = item.verts[j];
          const f = (y - A.wp[1]) / (B.wp[1] - A.wp[1]);
          const mix = new Map();
          for (const [v, w] of A.mix) mix.set(v, (mix.get(v) ?? 0) + w * (1 - f));
          for (const [v, w] of B.mix) mix.set(v, (mix.get(v) ?? 0) + w * f);
          item.verts.push({ mix: [...mix], wp: A.wp.map((x, j2) => x + (B.wp[j2] - x) * f) });
          mids.set(k, item.verts.length - 1);
        }
        return mids.get(k);
      };
      let tris = item.tris;
      const keyOf = (t) => t.sg;
      const allCuts = new Set();
      for (const t of tris) if (t.stone && Math.abs(t.n[1]) <= 0.3) for (const y of cutsOf.get(keyOf(t)) ?? []) allCuts.add(y);
      for (const y of allCuts) {
        const out = [];
        for (const t of tris) {
          const cs = t.stone && Math.abs(t.n[1]) <= 0.3 ? cutsOf.get(keyOf(t)) ?? [] : [];
          const ys = t.c.map((v) => item.verts[v].wp[1]);
          if (!cs.includes(y) || Math.min(...ys) >= y - 1e-9 || Math.max(...ys) <= y + 1e-9) { out.push(t); continue; }
          const up = t.c.filter((v, k) => ys[k] > y), dn = t.c.filter((v, k) => ys[k] <= y);
          const lone = up.length === 1 ? up[0] : dn[0];
          const r = t.c.indexOf(lone);
          const [a0, b0, c0] = [t.c[r], t.c[(r + 1) % 3], t.c[(r + 2) % 3]];
          const m1 = cutPoint(a0, b0, y), m2 = cutPoint(c0, a0, y);
          out.push({ ...t, c: [a0, m1, m2] }, { ...t, c: [m1, b0, c0] }, { ...t, c: [m1, c0, m2] });
        }
        tris = out;
      }
      item.tris = tris;
    }
    const walls = [];
    for (const item of items) for (const t of item.tris) if (t.stone && Math.abs(t.n[1]) <= 0.3) walls.push({ item, t });
    const wf = walls.map(({ t }, i) => (t.smooth ? t.sg : 't' + i));
    const votes = new Map();
    walls.forEach(({ item, t }, i) => {
      const P = t.c.map((v) => item.verts[v].wp);
      const sh = shade.get(t.sg);
      if (!sh) return;
      const c = [0, 1, 2].map((j) => (P[0][j] + P[1][j] + P[2][j]) / 3);
      const r = under(c, t.n);
      const a = Math.hypot(...cross(sub(P[1], P[0]), sub(P[2], P[0])));
      const v = votes.get(wf[i]) ?? [0, 0];
      v[r && Math.abs(r.top - sh.top) <= size * 0.005 ? 0 : 1] += a;
      votes.set(wf[i], v);
    });
    walls.forEach(({ item, t }, i) => {
      const v = votes.get(wf[i]);
      if (!v || v[0] < v[1]) return;
      const P = t.c.map((x) => item.verts[x].wp);
      const sh = shade.get(t.sg);
      if ((P[0][1] + P[1][1] + P[2][1]) / 3 > sh.cut) { t.shadow = true; t.fade = [sh.cut, sh.top]; }
    });
  }

  const stone = [];
  for (const item of items) for (const t of item.tris) if (t.stone) stone.push({ item, t });
  const root = stone.map((_, i) => i);
  const find = (i) => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; };
  const at = new Map();
  stone.forEach(({ item, t }, i) => t.c.forEach((v) => {
    const k = pk(item.verts[v].wp);
    if (at.has(k)) root[find(i)] = find(at.get(k)); else at.set(k, i);
  }));
  const sf = facesOf(stone);
  const faceFirst = new Map();
  sf.forEach((f, i) => { if (f === null) return; if (faceFirst.has(f)) root[find(i)] = find(faceFirst.get(f)); else faceFirst.set(f, i); });
  const span = new Map();
  stone.forEach(({ item, t }, i) => {
    const r = find(i);
    const s = span.get(r) ?? [Infinity, -Infinity];
    for (const v of t.c) { s[0] = Math.min(s[0], item.verts[v].wp[1]); s[1] = Math.max(s[1], item.verts[v].wp[1]); }
    span.set(r, s);
  });

  const recess = new Map();
  if (opt.cover > 0) {
    const gr = stone.map((_, i) => i);
    const gf = (i) => { while (gr[i] !== i) i = gr[i] = gr[gr[i]]; return i; };
    const vat = new Map();
    stone.forEach(({ item, t }, i) => t.c.forEach((v) => {
      const k = pk(item.verts[v].wp) + '|' + t.n.map((x) => Math.round(x * 100)).join(',');
      if (vat.has(k)) gr[gf(i)] = gf(vat.get(k)); else vat.set(k, i);
    }));
    sf.forEach((f, i) => { if (f !== null) gr[gf(i)] = gf(faceFirst.get(f)); });
    const pts = new Map();
    stone.forEach(({ item, t }, i) => {
      const r = gf(i);
      if (!pts.has(r)) pts.set(r, { n: t.n, list: [] });
      const P = t.c.map((v) => item.verts[v].wp);
      const g = pts.get(r);
      for (const [x, u, w] of [[1 / 3, 1 / 3, 1 / 3], [0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6]]) g.list.push([0, 1, 2].map((k) => P[0][k] * x + P[1][k] * u + P[2][k] * w));
    });
    for (const [r, { n, list }] of pts) {
      const a = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm(cross(a, n)), w = cross(n, u);
      const flat = Math.abs(n[1]) > 0.7;
      const dirs = (flat ? [0, 1, 2, 3] : [0]).map((k) => { const an = k * Math.PI / 4; return [0, 1, 2].map((j) => u[j] * Math.cos(an) + w[j] * Math.sin(an)); });
      const step = Math.max(1, Math.floor(list.length / 24));
      let sum = 0, cnt = 0;
      const ext = Math.max(...[0, 1, 2].map((j) => Math.max(...list.map((q) => q[j])) - Math.min(...list.map((q) => q[j]))));
      for (let li = 0; li < list.length; li += step) {
        let best = 0;
        for (const d of dirs) {
          const neg = d.map((x) => -x);
          let deep = 0, width = Infinity;
          for (const f of [0.01, 0.03, 0.06, 0.1, 0.15, 0.22]) {
            const q = list[li].map((x, j) => x + n[j] * size * f);
            const a1 = cast.dist(q, d, size * 0.002, size * opt.reach), a2 = cast.dist(q, neg, size * 0.002, size * opt.reach);
            if (a1 === Infinity || a2 === Infinity) break;
            deep = f * size; width = Math.min(width, a1 + a2);
          }
          if (deep) best += Math.min(1, opt.ratio * deep / Math.max(width, ext * 1.25)) / dirs.length;
        }
        sum += best; cnt++;
      }
      const raw = cnt ? sum / cnt : 0;
      recess.set(r, Math.max(0, Math.min(1, (raw - opt.shallow) / (1 - opt.shallow))));
    }
    stone.forEach((e, i) => { e.t.recess = recess.get(gf(i)) ?? 0; });
  }

  const o0 = (m) => apply(m, [0, 0, 0]);
  const smooth = new Map();
  if (!opt.flat) for (const { item, t } of stone) {
    const nA = item.attrs.find((a) => a.name === 'NORMAL');
    if (!nA) continue;
    if (!smooth.has(item)) smooth.set(item, new Map());
    const sm = smooth.get(item), z = o0(item.matrix);
    for (const v of t.c) {
      const ln = [0, 1, 2].map((k) => item.verts[v].mix.reduce((s2, [src, wt]) => s2 + nA.data[src * 3 + k] * wt, 0));
      const wn = norm(apply(item.matrix, ln).map((x, k) => x - z[k]));
      const ok = dot(wn, t.n) > Math.cos(ROUND);
      const was = sm.get(v);
      sm.set(v, was === undefined ? (ok ? wn : null) : (ok && was ? was : null));
    }
  }
  const brickOf = new Map();
  const brickInfo = new Map();
  if (opt.bricks > 0 || opt.brickDebug) {
    const br = stone.map((_, i) => i);
    const bf = (i) => { while (br[i] !== i) i = br[i] = br[br[i]]; return i; };
    const byIndex = new Map();
    const edges = new Map();
    stone.forEach(({ item, t }, i) => {
      for (const v of t.c) {
        const k = (opt.brickParts ? pk(item.verts[v].wp) : `${items.indexOf(item)}:${v}`) + `|${t.cell}`;
        if (opt.brickEdges) continue;
        if (byIndex.has(k)) br[bf(i)] = bf(byIndex.get(k)); else byIndex.set(k, i);
      }
      const ks = t.c.map((v) => pk(item.verts[v].wp));
      for (let k = 0; k < 3; k++) {
        const e = [ks[k], ks[(k + 1) % 3]].sort().join('|');
        const list = edges.get(e) ?? [];
        list.push([i, t.c[(k + 2) % 3], t.c[k]]);
        edges.set(e, list);
      }
    });
    const fold = Math.sin(opt.brickFold * Math.PI / 180);
    const flat = opt.brickFlat ? Math.cos(opt.brickFlat * Math.PI / 180) : 2;
    if (!opt.brickParts) for (const list of edges.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const A = stone[list[a][0]], B = stone[list[b][0]];
      if (A.t.cell !== B.t.cell) continue;
      const pa = A.item.verts[list[a][2]].wp;
      const qb = norm(sub(B.item.verts[list[b][1]].wp, pa)), qa = norm(sub(A.item.verts[list[a][1]].wp, pa));
      if ((dot(A.t.n, qb) < -fold && dot(B.t.n, qa) < -fold) || dot(A.t.n, B.t.n) > flat) br[bf(list[a][0])] = bf(list[b][0]);
    }
    const auto = new Map();
    if (spec) stone.forEach(({ item, t }, i) => {
      const b = auto.get(bf(i)) ?? { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
      for (const v of t.c) for (let j = 0; j < 3; j++) { b.lo[j] = Math.min(b.lo[j], item.verts[v].wp[j]); b.hi[j] = Math.max(b.hi[j], item.verts[v].wp[j]); }
      auto.set(bf(i), b);
    });
    const keyOf = stone.map(({ item, t }, i) => {
      const P = t.c.map((v) => item.verts[v].wp);
      const k = spec?.default?.({ c: [0, 1, 2].map((j) => (P[0][j] + P[1][j] + P[2][j]) / 3), n: t.n, ...auto.get(bf(i)) });
      return k === null || k === undefined ? bf(i) : 'k' + k;
    });
    const ids = [...new Set(keyOf)];
    let seed = [...basename(file)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
    ids.forEach((r, n) => brickInfo.set(r, { n, level: 0, span: [Infinity, -Infinity], lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], sides: new Map() }));
    stone.forEach(({ item, t }, i) => {
      const r = keyOf[i];
      brickOf.set(i, r);
      const bi = brickInfo.get(r);
      const P = t.c.map((v) => item.verts[v].wp);
      for (const q of P) for (let j = 0; j < 3; j++) { bi.lo[j] = Math.min(bi.lo[j], q[j]); bi.hi[j] = Math.max(bi.hi[j], q[j]); }
      bi.span = [bi.lo[1], bi.hi[1]];
      const k = t.n.map((x) => Math.round(x * 10)).join(',');
      const a = Math.hypot(...cross(sub(P[1], P[0]), sub(P[2], P[0])));
      bi.faces = bi.faces ?? new Map();
      bi.faces.set(k, (bi.faces.get(k) ?? 0) + a);
      t.fkey = k;
      if (Math.abs(t.n[1]) > 0.5) return;
      const e = bi.sides.get(k) ?? { n: t.n, a: 0 };
      e.a += a;
      bi.sides.set(k, e);
    });
    stone.forEach(({ item, t }, i) => {
      const bi = brickInfo.get(brickOf.get(i));
      const P = t.c.map((v) => item.verts[v].wp);
      const a = Math.hypot(...cross(sub(P[1], P[0]), sub(P[2], P[0])));
      bi.cov = (bi.cov ?? 0) + a * (t.recess ?? 0);
      bi.area = (bi.area ?? 0) + a;
    });
    if (spec?.joint) stone.forEach(({ item, t }) => {
      const P = t.c.map((v) => item.verts[v].wp);
      t.joint = spec.joint({ c: [0, 1, 2].map((j) => (P[0][j] + P[1][j] + P[2][j]) / 3) });
    });
    stone.forEach(({ t }, i) => {
      const bi = brickInfo.get(brickOf.get(i));
      t.brick = bi.n;
      t.bi = bi;
      t.fa = bi.faces.get(t.fkey) / Math.max(...bi.faces.values());
    });
    const cell = size * 0.35;
    const hash = (x, y, z) => { let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32; };
    const ease = (f) => f * f * (3 - 2 * f);
    const wash = (p) => {
      const q = p.map((x) => x / cell), i0 = q.map(Math.floor), f = q.map((x, j) => ease(x - i0[j]));
      let sum = 0;
      for (const dx of [0, 1]) for (const dy of [0, 1]) for (const dz of [0, 1]) sum += hash(i0[0] + dx, i0[1] + dy, i0[2] + dz) * (dx ? f[0] : 1 - f[0]) * (dy ? f[1] : 1 - f[1]) * (dz ? f[2] : 1 - f[2]);
      return sum;
    };
    const order = [...brickInfo.values()].map((bi) => [rnd(), bi]).sort((a, b) => a[0] - b[0]);
    order.forEach(([, bi], i) => { bi.stone = stones.length ? i % stones.length : 0; });
    if (spec?.stone) for (const bi of brickInfo.values()) bi.stone = spec.stone({ c: [0, 1, 2].map((j) => (bi.lo[j] + bi.hi[j]) / 2), lo: bi.lo, hi: bi.hi }) ?? bi.stone;
    for (const bi of brickInfo.values()) {
      const c = [0, 1, 2].map((j) => (bi.lo[j] + bi.hi[j]) / 2);
      bi.tone = opt.brickPick === 'wash' ? Math.max(0, Math.min(1, 0.5 + 1.6 * (wash(c) - 0.5) + 0.3 * (rnd() - 0.5)))
        : opt.brickPick === 'few' ? Math.floor(rnd() * 4) / 3 : rnd();
      bi.level = Math.min(5, Math.floor(bi.tone * 6));
    }
    for (const bi of brickInfo.values()) bi.face = [...bi.sides.values()].reduce((m, e) => (e.a > m.a ? e : m), { n: null, a: 0 }).n;
    console.log(`${file}: ${ids.length} bricks`);
    if (opt.brickDebug === 3) for (const bi of brickInfo.values()) console.log(bi.n, bi.lo.map((x) => x.toFixed(3)).join(' '), '|', bi.hi.map((x) => x.toFixed(3)).join(' '));
  }

  stone.forEach(({ item, t }, i) => {
    const bi = brickInfo.get(brickOf.get(i));
    const sp = bi ? bi.span : span.get(find(i));
    const edge = bi && bi.face && Math.abs(t.n[1]) <= 0.5 && Math.abs(dot(t.n, bi.face)) < 0.7 ? 1 : 0;
    const sm = smooth.get(item);
    t.f = t.c.map((v) => {
      const p = item.verts[v].wp;
      const vn = (t.smooth && sm?.get(v)) || t.n;
      const ny = vn[1];
      const tiny = sp[1] - sp[0] < size * 0.04;
      const short = sp[1] - sp[0] < (hi[1] - lo[1]) * opt.shortPiece;
      const hn = bi && opt.brickPick === 'none' && !opt.brickStones ? (p[1] - sp[0]) / ((sp[1] - sp[0]) || 1) : (p[1] - lo[1]) / ((hi[1] - lo[1]) || 1);
      const hp = (p[1] - sp[0]) / ((sp[1] - sp[0]) || 1);
      const sunT = (1 - Math.abs(ny)) * dot(norm([vn[0], 0, vn[2]]), SUN);
      const cov = tiny ? 0 : t.recess ?? 0;
      const shf = t.shadow && !tiny ? (t.fade ? Math.max(0, Math.min(1, (p[1] - t.fade[0]) / ((t.fade[1] - t.fade[0]) || 1))) : 1) : 0;
      return [ny, hn, hp, bi ? 1 : tiny || short ? 0 : 1, sunT, cov, shf];
    });
    t.tones = t.f.map(([ny2, hn, hp, sides, sunT, cov, shf]) => {
      if (bi && opt.brickStones) {
        const [foot, head, top, bottom] = stones[bi.stone];
        const toV = (l) => l / L_SPAN;
        const big = t.fa >= opt.stoneDent;
        let tone = big && ny2 > opt.stoneTilt ? top : big && ny2 < -opt.stoneTilt ? bottom : foot + (head - foot) * hp;
        tone += toV(-opt.stoneSun * sunT + opt.stoneHeight * (1 - hn) + opt.stoneRecess * bi.cov / (bi.area || 1) + opt.stoneShadow * shf);
        if (t.fa < 0.3 && edge && ny2 <= opt.stoneTilt) tone += toV(opt.stoneSeam);
        if (t.joint) tone = Math.max(tone, foot) + toV(opt.stoneJoint);
        return Math.max(0.004, Math.min(0.996, tone));
      }
      if (bi && opt.brickPick !== 'none') {
        const g = ((opt.maxBand - opt.minBand) / 6 - opt.brickGap) * opt.brickGrad;
        const mid = opt.minBand + (opt.maxBand - opt.minBand) * bi.tone;
        const face = ny2 < -0.5 ? 2 * opt.brickSide : ny2 > 0.5 ? 0 : opt.brickSide;
        return Math.max(opt.min, Math.min(opt.max, mid + (edge ? g / 2 : g * (0.5 - hp)) + face));
      }
      let tone = ny2 >= 0 ? opt.side + (opt.up - opt.side) * ny2 : opt.side + (opt.down - opt.side) * Math.sqrt(-ny2);
      tone += ny2 < -0.1 ? opt.height * Math.max(0, 0.5 - hn) : opt.height * (0.5 - hn);
      tone += sides * opt.sideFade * (1 - Math.abs(ny2)) * (0.5 - hp);
      tone -= opt.sun * sunT;
      tone += opt.cover * cov + opt.shadow * shf;
      if (bi && opt.brickWidth) return opt.minBand + bi.tone * (opt.maxBand - opt.minBand - opt.brickWidth) + Math.max(0, Math.min(1, tone)) * opt.brickWidth;
      if (bi) tone += bi.tone * opt.brickTones;
      return Math.max(opt.min, Math.min(opt.max, tone));
    });
    if (bi && opt.brickDebug) {
      const LOUD = ['8,0', '3,1', '5,2', '6,0', '4,2', '1,1', '5,0'];
      if (opt.brickDebug === 2) { t.cell = LOUD[opt.brickStones ? stones.length - 1 - bi.stone : bi.level]; t.tones = t.tones.map(() => 0.35); } else {
        t.cell = LOUD[bi.n % LOUD.length];
        t.tones = t.tones.map(() => 0.2 + 0.3 * (Math.floor(bi.n / LOUD.length) % 3));
      }
    }
  });

  if (opt.keepMean) {
    let was = 0, now = 0, area = 0;
    for (const { item, t } of stone) {
      const P = t.c.map((v) => item.verts[v].wp);
      const a = Math.hypot(...cross(sub(P[1], P[0]), sub(P[2], P[0]))) / 2;
      was += a * t.was; now += a * (t.tones[0] + t.tones[1] + t.tones[2]) / 3; area += a;
    }
    const shift = opt.keepMean * (was - now) / (area || 1);
    for (const { t } of stone) t.tones = t.tones.map((x) => Math.max(opt.min, Math.min(opt.max, x + shift)));
  }

  if (!opt.flat) {
    const weld = new Map();
    for (const { item, t } of stone) {
      const nA = item.attrs.find((a) => a.name === 'NORMAL');
      if (!nA) continue;
      const z = o0(item.matrix);
      t.c.forEach((v, k) => {
        const ln = [0, 1, 2].map((j) => item.verts[v].mix.reduce((s2, [src, wt]) => s2 + nA.data[src * 3 + j] * wt, 0));
        const wn = norm(apply(item.matrix, ln).map((x, j) => x - z[j]));
        const key = pk(item.verts[v].wp) + '|' + t.cell + '|' + (t.brick ?? '') + (t.joint ? 'j' : '') + '|' + wn.map((x) => Math.round(x * 50)).join(',');
        if (!weld.has(key)) weld.set(key, []);
        weld.get(key).push([t, k, dot(wn, t.n) > Math.cos(ROUND)]);
      });
    }
    for (const list of weld.values()) {
      if (list.length < 2 || !list.every(([, , round]) => round)) continue;
      const mean = list.reduce((s2, [t, k]) => s2 + t.tones[k], 0) / list.length;
      for (const [t, k] of list) t.tones[k] = mean;
    }
  }

  if (opt.dump) {
    const r = (x) => Math.round(x * 1e4) / 1e4;
    const out = { pos: [], nrm: [], uv: [], f: [], b: [], was: [], area: [] };
    for (const item of items) {
      const nA = item.attrs.find((a) => a.name === 'NORMAL'), uA = item.attrs.find((a) => a.name === 'TEXCOORD_0');
      const m = item.matrix;
      for (const t of item.tris) {
        const P = t.c.map((v) => item.verts[v].wp);
        const ar = Math.hypot(...cross(sub(P[1], P[0]), sub(P[2], P[0]))) / 2;
        if (t.stone) { out.was.push(r(t.was)); out.area.push(r(ar)); }
        t.c.forEach((v, k) => {
          const vert = item.verts[v];
          out.pos.push(...vert.wp.map(r));
          let n = nA ? [0, 1, 2].map((j) => vert.mix.reduce((s2, [src, w]) => s2 + nA.data[src * 3 + j] * w, 0)) : t.n;
          n = norm([0, 1, 2].map((rr) => m[rr] * n[0] + m[4 + rr] * n[1] + m[8 + rr] * n[2]));
          out.nrm.push(...n.map((x) => Math.round(x * 1e3) / 1e3));
          if (t.stone) {
            const [cu, cv] = t.cell.split(',').map(Number);
            out.uv.push((cu + 0.5) / 16, -1 - cv);
            out.f.push(...t.f[k].map(r));
            if (t.bi) {
              const ax = t.bi.hi[0] - t.bi.lo[0] >= t.bi.hi[2] - t.bi.lo[2] ? 0 : 2;
              out.b.push(t.brick, r(t.fa), r((vert.wp[ax] - t.bi.lo[ax]) / ((t.bi.hi[ax] - t.bi.lo[ax]) || 1)));
            }
          } else out.uv.push(...[0, 1].map((j) => r(vert.mix.reduce((s2, [src, w]) => s2 + uA.data[src * 2 + j] * w, 0))));
        });
      }
    }
    out.keepMean = !!opt.keepMean;
    mkdirSync(opt.dump, { recursive: true });
    writeFileSync(resolve(opt.dump, basename(dirname(file)) + '__' + basename(file, '.glb') + '.json'), JSON.stringify(out));
    return { corners: out.f.length / 7, tris: out.pos.length / 9 };
  }

  const replaced = new Map();
  let corners = 0;
  for (const item of items) {
    const { prim } = item;
    const keys = new Map();
    const order = [];
    const indices = [];
    const pA = item.attrs.find((a) => a.name === 'POSITION');
    const local = (v) => [0, 1, 2].map((k) => item.verts[v].mix.reduce((s2, [src, wt]) => s2 + pA.data[src * 3 + k] * wt, 0));
    for (const t of item.tris) for (let k = 0; k < 3; k++) {
      const v = t.c[k];
      let uv = null;
      let fn = null;
      if (opt.flat && t.stone) { const [a, b, c] = t.c.map(local); fn = norm(cross(b.map((x, j) => x - a[j]), c.map((x, j) => x - a[j]))); }
      if (t.stone) {
        const [cu, cv] = t.cell.split(',').map(Number);
        uv = [(cu + 0.5) / 16, (cv + t.tones[k]) / 4];
        corners++;
      }
      const key = (uv ? `${v}:${uv[0].toFixed(5)},${uv[1].toFixed(5)}` : `${v}`) + (fn ? `:${fn.map((x) => x.toFixed(3))}` : '');
      if (!keys.has(key)) { keys.set(key, order.length); order.push({ v, uv, fn }); }
      indices.push(keys.get(key));
    }
    const write = (a, isUv) => {
      const acc = json.accessors[a.ai];
      const [bytes, kind] = COMPONENT[acc.componentType];
      const w = WIDTH[acc.type];
      const buf = Buffer.alloc(bytes * w * order.length);
      const ints = acc.componentType !== 5126;
      const joints = a.name.startsWith('JOINTS');
      order.forEach(({ v, uv, fn }, i) => {
        const vert = item.verts[v];
        for (let k = 0; k < w; k++) {
          let x;
          if (isUv && uv) x = uv[k];
          else if (fn && a.name === 'NORMAL') x = fn[k];
          else if (joints) { const top = vert.mix.reduce((m, e) => (e[1] > m[1] ? e : m)); x = a.data[top[0] * w + k]; }
          else x = vert.mix.reduce((s, [src, wt]) => s + a.data[src * w + k] * wt, 0);
          if (ints) x = Math.round(x);
          buf[`write${kind}`](x, (i * w + k) * bytes);
        }
      });
      replaced.set(a.ai, buf);
      acc.count = order.length;
    };
    for (const a of item.attrs) write(a, a.name === 'TEXCOORD_0');
    for (const t of item.targets) for (const a of t) write(a, false);
    for (const a of item.attrs) if (a.name === 'NORMAL') {
      const buf = replaced.get(a.ai);
      for (let i = 0; i < order.length; i++) {
        const n = norm([buf.readFloatLE(i * 12), buf.readFloatLE(i * 12 + 4), buf.readFloatLE(i * 12 + 8)]);
        n.forEach((x, k) => buf.writeFloatLE(x, i * 12 + k * 4));
      }
    }
    const wide = order.length > 65535;
    const ib = Buffer.alloc(indices.length * (wide ? 4 : 2));
    indices.forEach((x, i) => (wide ? ib.writeUInt32LE(x, i * 4) : ib.writeUInt16LE(x, i * 2)));
    const ia = json.accessors[prim.indices];
    ia.componentType = wide ? 5125 : 5123;
    ia.count = indices.length;
    delete ia.min; delete ia.max;
    replaced.set(prim.indices, ib);
  }
  repack(glb, replaced);
  json.accessors.forEach((a, ai) => {
    if (a.bufferView === undefined || !a.min) return;
    const { data, width, count } = readAccessor(glb, ai);
    const mn = new Array(width).fill(Infinity), mx = new Array(width).fill(-Infinity);
    for (let i = 0; i < count; i++) for (let k = 0; k < width; k++) { mn[k] = Math.min(mn[k], data[i * width + k]); mx[k] = Math.max(mx[k], data[i * width + k]); }
    a.min = mn; a.max = mx;
  });
  let target = file;
  if (opt.out) {
    const dir = resolve(opt.out, basename(dirname(file)));
    mkdirSync(resolve(dir, 'Textures'), { recursive: true });
    if (!existsSync(resolve(dir, 'Textures', 'colormap.png'))) copyFileSync(resolve(ROOT, 'kits', 'colormap.png'), resolve(dir, 'Textures', 'colormap.png'));
    target = resolve(dir, basename(file));
  }
  writeGlb(target, json, glb.bin, writeFileSync);
  const tris = items.reduce((s, it) => s + it.tris.length, 0);
  return { corners, tris };
}

const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (x) => Math.max(0, Math.min(1, x));
const lerp = (a, b, t) => a + (b - a) * t;

const SKY = (() => {
  const out = [];
  const n = 64;
  const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((i + 0.5) / n);
    out.push([Math.cos(g * i) * r, Math.sin(g * i) * r, Math.sqrt(1 - r * r)]);
  }
  return out;
})();

function frame(n) {
  const a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const t = unit(cross(n, a));
  return [t, cross(n, t)];
}

function facing(n) {
  if (n[1] > 0.7) return 0;
  if (n[1] < -0.5) return 2;
  return 1;
}

function nearest(tree, tris, o, d, far) {
  const inv = d.map((x) => 1 / x);
  const stack = [tree.root];
  let best = far;
  while (stack.length) {
    const node = stack.pop();
    if (!hitBox(node.b, o, inv, best)) continue;
    if (node.left) { stack.push(node.left, node.right); continue; }
    for (let i = node.start; i < node.end; i++) {
      const at = hitTriangle(o, d, tris[tree.order[i]]);
      if (at > 0 && at < best) best = at;
    }
  }
  return best < far ? best : null;
}

const TAUPE_L = [0.70, 0.68, 0.65, 0.62, 0.59, 0.57, 0.54, 0.52, 0.49, 0.47, 0.44];
const lightness = (v) => {
  const x = Math.max(0, Math.min(1, v)) * 10;
  const i = Math.min(9, Math.floor(x));
  return lerp(TAUPE_L[i], TAUPE_L[i + 1], x - i);
};

function tone(file) {
  const glb = readGlb(file);
  const [cu, cr] = LANES[opt.bands].split(',').map(Number);
  const inCell = (u, v) => u >= cu / 16 && u <= (cu + 1) / 16 && v >= cr / 4 && v <= (cr + 1) / 4;
  const all = [];
  for (const mesh of glb.json.meshes ?? []) for (const prim of mesh.primitives ?? []) {
    if (prim.indices === undefined || (prim.mode ?? 4) !== 4) continue;
    const m = primitiveMatrix(glb.json, prim);
    const pos = readAccessor(glb, prim.attributes.POSITION).data;
    const idx = readAccessor(glb, prim.indices).data;
    for (let t = 0; t < idx.length; t += 3) {
      all.push([0, 1, 2].map((k) => apply(m, [pos[idx[t + k] * 3], pos[idx[t + k] * 3 + 1], pos[idx[t + k] * 3 + 2]])));
    }
  }
  const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
  for (const tri of all) for (const p of tri) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); }
  const size = Math.max(...sub(hi, lo));
  const tree = buildTree(all);

  const stone = [];
  for (const prim of editablePrimitives(glb.json)) {
    if (prim.attributes.TEXCOORD_0 === undefined || prim.targets) continue;
    if (glb.json.accessors[prim.attributes.TEXCOORD_0].componentType !== 5126) continue;
    const m = primitiveMatrix(glb.json, prim);
    const pos = readAccessor(glb, prim.attributes.POSITION).data;
    const uv = readAccessor(glb, prim.attributes.TEXCOORD_0).data;
    const idx = Array.from(readAccessor(glb, prim.indices).data);
    const world = [];
    for (let i = 0; i < pos.length / 3; i++) world.push(apply(m, [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]));
    const tris = [];
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
      const u = (uv[a * 2] + uv[b * 2] + uv[c * 2]) / 3;
      const v = (uv[a * 2 + 1] + uv[b * 2 + 1] + uv[c * 2 + 1]) / 3;
      if (!inCell(u, v)) continue;
      const n = cross(sub(world[b], world[a]), sub(world[c], world[a]));
      const l = Math.hypot(...n);
      if (!l) continue;
      const normal = n.map((x) => x / l);
      tris.push({ t, normal, area: l / 2, kind: facing(normal) });
    }
    if (tris.length) stone.push({ prim, world, uv: Float32Array.from(uv), idx, tris });
  }
  if (!stone.length) { console.log(`${file}: no stone in ${opt.bands}`); return; }

  let y0 = Infinity; let y1 = -Infinity;
  for (const s of stone) for (const { t } of s.tris) for (let k = 0; k < 3; k++) {
    const y = s.world[s.idx[t + k]][1];
    y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const low = (y) => (y1 > y0 ? (y1 - y) / (y1 - y0) : 0.5);
  const ranges = [opt.top, opt.side, opt.under];

  const faces = [];
  for (const s of stone) {
    const parent = s.tris.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const byPoint = new Map();
    s.tris.forEach((tri, i) => { for (let k = 0; k < 3; k++) { const p = s.idx[tri.t + k]; if (!byPoint.has(p)) byPoint.set(p, []); byPoint.get(p).push(i); } });
    for (const list of byPoint.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const p = s.tris[list[a]]; const q = s.tris[list[b]];
      if (p.kind === q.kind && dot(p.normal, q.normal) > 0.97) parent[find(list[a])] = find(list[b]);
    }
    const groups = new Map();
    s.tris.forEach((tri, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(tri); });
    for (const list of groups.values()) {
      const face = { id: faces.length, s, tris: list, kind: list[0].kind };
      for (const tri of list) tri.face = face;
      faces.push(face);
    }
  }

  const far = opt.reach[0] * size;
  const eps = size * 1e-4;
  for (const face of faces) {
    const { s } = face;
    const big = [...face.tris].sort((a, b) => b.area - a.area).slice(0, 12);
    let hit = 0; let n = 0;
    for (const tri of big) {
      const [a, b, c] = [0, 1, 2].map((k) => s.world[s.idx[tri.t + k]]);
      const o0 = [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3);
      const o = add(o0, tri.normal, eps);
      const [t1, t2] = frame(tri.normal);
      for (const [x, y, z] of SKY) {
        const d = unit(add(add(tri.normal.map((w) => w * z), t1, x), t2, y));
        if (nearest(tree, all, o, d, far) !== null) hit++;
        n++;
      }
    }
    face.closed = n ? hit / n : 0;
    face.dark = clamp((face.closed - opt.open[0]) / (opt.shut[0] - opt.open[0]));
  }

  for (const face of faces) {
    const pts = face.tris.flatMap((tri) => [0, 1, 2].map((k) => face.s.idx[tri.t + k]));
    const ps = pts.map((i) => face.s.world[i]);
    face.lo = [0, 1, 2].map((k) => Math.min(...ps.map((p) => p[k])));
    face.hi = [0, 1, 2].map((k) => Math.max(...ps.map((p) => p[k])));
    face.c = face.lo.map((x, k) => (x + face.hi[k]) / 2);
    face.n = unit(face.tris.reduce((a, t) => add(a, t.normal, t.area), [0, 0, 0]));
    face.area = face.tris.reduce((a, t) => a + t.area, 0);
    face.span = Math.max(...face.hi.map((x, k) => x - face.lo[k]));
    const ys = ps.map((p) => p[1]);
    const ws = pts.map((i) => face.s.uv[i * 2 + 1] * 4 - cr);
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const mw = ws.reduce((a, b) => a + b, 0) / ws.length;
    let sxy = 0; let sxx = 0;
    ys.forEach((y, k) => { sxy += (y - my) * (ws[k] - mw); sxx += (y - my) ** 2; });
    const slope = sxx > 1e-12 ? sxy / sxx : 0;
    face.wasAt = (y) => mw + slope * (y - my);
  }
  {
    const q = size * 1e-4;
    const sides = faces.filter((f) => f.kind === 1);
    const parent = new Map(sides.map((f) => [f, f]));
    const find = (f) => { while (parent.get(f) !== f) f = parent.get(f); return f; };
    const byPoint = new Map();
    for (const f of sides) for (const tri of f.tris) for (let k = 0; k < 3; k++) {
      const key = f.s.world[f.s.idx[tri.t + k]].map((x) => Math.round(x / q)).join(',');
      if (byPoint.has(key)) { const r = find(byPoint.get(key)); const t = find(f); if (r !== t) parent.set(t, r); } else byPoint.set(key, f);
    }
    const sec = new Map();
    for (const f of sides) { const r = find(f); if (!sec.has(r)) sec.set(r, [Infinity, -Infinity]); const z = sec.get(r); z[0] = Math.min(z[0], f.lo[1]); z[1] = Math.max(z[1], f.hi[1]); }
    for (const f of sides) f.section = sec.get(find(f));
  }
  for (const face of faces) {
    const [a, b] = ranges[face.kind];
    const z = face.section;
    const piece = (y) => (z && z[1] - z[0] > 1e-6 ? opt.piece[0] * ((z[1] - y) / (z[1] - z[0]) - 0.5) : 0);
    face.nowAt = (y) => { const h = low(y); return lerp(lerp(a, b, h) + piece(y), lerp(opt.deep[0], opt.deep[1], h), face.dark); };
  }

  const parts = [];
  {
    const q = size * 1e-4;
    const parent = faces.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
    const byPoint = new Map();
    faces.forEach((f, fi) => { for (const tri of f.tris) for (let k = 0; k < 3; k++) {
      const key = f.s.world[f.s.idx[tri.t + k]].map((x) => Math.round(x / q)).join(',');
      if (byPoint.has(key)) parent[find(fi)] = find(byPoint.get(key)); else byPoint.set(key, fi);
    } });
    const groups = new Map();
    faces.forEach((f, fi) => { const r = find(fi); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(f); });
    for (const list of groups.values()) {
      const part = { id: parts.length, faces: list, area: list.reduce((x, f) => x + f.area, 0), shift: 0 };
      for (const f of list) f.part = part;
      parts.push(part);
    }
  }
  const samples = [];
  for (const f of faces) for (const tri of f.tris) {
    const ids = [0, 1, 2].map((k) => f.s.idx[tri.t + k]);
    const y = ids.reduce((x, i) => x + f.s.world[i][1], 0) / 3;
    const was = ids.reduce((x, i) => x + f.s.uv[i * 2 + 1] * 4 - cr, 0) / 3;
    samples.push({ part: f.part, kind: f.kind, h: low(y), w: tri.area, was: lightness(was), now: lightness(f.nowAt(y)) });
  }
  const trend = (key) => {
    const fit = [0, 1, 2].map((kind) => {
      let n = 0; let sx = 0; let sy = 0; let sxx = 0; let sxy = 0;
      for (const p of samples) if (p.kind === kind) { n += p.w; sx += p.w * p.h; sy += p.w * p[key]; sxx += p.w * p.h * p.h; sxy += p.w * p.h * p[key]; }
      if (!n) return () => 0;
      const d = n * sxx - sx * sx;
      const b = Math.abs(d) > 1e-12 ? (n * sxy - sx * sy) / d : 0;
      const c = (sy - b * sx) / n;
      return (h) => c + b * h;
    });
    const res = new Map(parts.map((part) => [part, [0, 0]]));
    for (const p of samples) { const r = res.get(p.part); r[0] += p.w * (p[key] - fit[p.kind](p.h)); r[1] += p.w; }
    return new Map([...res].map(([part, [x, w]]) => [part, w ? x / w : 0]));
  };
  const wasRes = trend('was');
  const nowRes = trend('now');
  const stoneArea = parts.reduce((x, part) => x + part.area, 0);
  const big = parts.filter((part) => part.area >= opt.big[0] * stoneArea);
  const marked = [];
  for (let i = 0; i < big.length; i++) for (let j = i + 1; j < big.length; j++) {
    const d = wasRes.get(big[i]) - wasRes.get(big[j]);
    if (Math.abs(d) >= opt.mark[0]) marked.push({ A: big[i], B: big[j], sign: Math.sign(d) });
  }
  const LV = 0.26;
  const gap = (pr) => ((nowRes.get(pr.A) - pr.A.shift * LV) - (nowRes.get(pr.B) - pr.B.shift * LV)) * pr.sign;
  for (let pass = 0; pass < 30; pass++) {
    let moved = false;
    for (const pr of marked) {
      const short = opt.apart[0] - gap(pr);
      if (short <= 1e-4) continue;
      const dv = short / LV;
      const small = pr.A.area <= pr.B.area ? pr.A : pr.B;
      small.shift += (small === pr.A) === (pr.sign > 0) ? -dv : dv;
      moved = true;
    }
    if (!moved) break;
  }
  const unmet = marked.filter((pr) => gap(pr) < opt.apart[0] - 0.005).length;
  if (process.env.DBG) for (const part of parts) console.log('part', part.id, (part.area / stoneArea).toFixed(3), 'was', wasRes.get(part).toFixed(3), 'now', nowRes.get(part).toFixed(3), 'shift', part.shift.toFixed(3));

  const replaced = new Map();
  let added = 0;
  for (const s of stone) {
    const adder = vertexAdder(glb, s.prim);
    const owner = new Map();
    const stoneT = new Set(s.tris.map((x) => x.t));
    for (let t = 0; t < s.idx.length; t += 3) if (!stoneT.has(t)) for (let k = 0; k < 3; k++) owner.set(s.idx[t + k], null);
    const made = new Map();
    const copies = [];
    for (const tri of s.tris) for (let k = 0; k < 3; k++) {
      const i = s.idx[tri.t + k];
      if (!owner.has(i)) owner.set(i, tri.face);
      if (owner.get(i) === tri.face) continue;
      const key = `${i}:${tri.face.id}`;
      let j = made.get(key);
      if (j === undefined) { j = adder.add(i); made.set(key, j); copies.push({ j, from: i }); added++; }
      s.idx[tri.t + k] = j;
    }
    const base = s.world.length;
    const uv = new Float32Array((base + copies.length) * 2);
    uv.set(s.uv);
    for (const c of copies) s.world[c.j] = s.world[c.from];
    for (const tri of s.tris) for (let k = 0; k < 3; k++) {
      const i = s.idx[tri.t + k];
      const h = low(s.world[i][1]);
      const [a, b] = ranges[tri.face.kind];
      const v = Math.max(0.02, Math.min(0.98, tri.face.nowAt(s.world[i][1]) + tri.face.part.shift));
      uv[i * 2] = (cu + 0.5) / 16;
      uv[i * 2 + 1] = (cr + v) / 4;
    }
    adder.commit(s.idx, replaced);
    replaced.set(s.prim.attributes.TEXCOORD_0, Buffer.from(uv.buffer));
  }
  const count = stone.reduce((n, s) => n + s.tris.length, 0);
  const darkened = faces.filter((f) => f.dark > 0).length;
  console.log(`${file}: ${count} stone tris, ${faces.length} faces, ${darkened} darkened, ${marked.length} pairs kept apart${unmet ? ` (${unmet} short)` : ''}, ${parts.filter((p) => p.shift).length} parts moved, ${added} points doubled`);
  if (opt.dry) return;
  repack(glb, replaced);
  fixBounds(glb);
  writeGlb(file, glb.json, glb.bin, writeFileSync);
}

const spec = opt.spec ? await import(pathToFileURL(resolve(opt.spec))) : null;
for (let f of files) {
  if (style === 'tone') { tone(f); continue; }
  if (spec?.cut) {
    if (opt.out) {
      const dir = resolve(opt.out, basename(dirname(f)));
      mkdirSync(resolve(dir, 'Textures'), { recursive: true });
      copyFileSync(resolve(ROOT, 'kits', 'colormap.png'), resolve(dir, 'Textures', 'colormap.png'));
      copyFileSync(f, resolve(dir, basename(f)));
      f = resolve(dir, basename(f));
    }
    cutAlong(f, spec.cut, opt.bands.split(','));
  }
  const { corners, tris } = shade(f);
  console.log(`${f}: ${corners} stone corners, ${tris} triangles`);
}
