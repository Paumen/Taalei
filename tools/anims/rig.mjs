#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Object3D, Vector3, Quaternion, Matrix4, Triangle, QuaternionKeyframeTrack, VectorKeyframeTrack } from '../../catalog/app/vendor/three.core.min.js';
import { readGlb, writeGlb, readAccessor } from '../../catalog/tools/glb.mjs';

const HELP = `rig.mjs: give a standing four-legged or a swimming workfile the rig and moves of a rigged one.
  node tools/anims/rig.mjs <kit/model> <rigged kit/model> [more pairs] [--out <dir>]
The rigged model is fitted to the other on feet, belly, back and nose, a swimmer on length, height and width: its joints move along and
each point takes the weights of the nearest spot on it. Moves keep their rotations. On legs, steps scale
with leg length, the body is set so the lowest foot is about as high as on the rigged model, smoothed over time, and a neck
that would push the head through the ground bends less, as does a tail that hangs another way. Prints per move how far points stretch,
feet slip and the lowest point. Run tools/anims/share.mjs after.`;

const args = process.argv.slice(2);
const at = args.indexOf('--out');
const out = at < 0 ? null : args.splice(at, 2)[1];
if (args.length < 2 || args.length % 2) { console.log(HELP); process.exit(args.includes('--help') ? 0 : 1); }
const WORK = resolve(dirname(fileURLToPath(import.meta.url)), '../../kits/workfiles');
const LEGS = [['IKFrontLeg.L', 'FrontLowerLeg.L'], ['IKBackLeg.L', 'BackLowerLeg.L'], ['IKFrontLeg.R', 'FrontLowerLeg.R'], ['IKBackLeg.R', 'BackLowerLeg.R']];
const SOFT = 0.1;
const V = (a, i = 0) => new Vector3().fromArray(a, i);

function tree(json) {
  const nodes = json.nodes.map((n) => {
    const o = new Object3D();
    o.name = n.name;
    if (n.translation) o.position.fromArray(n.translation);
    if (n.rotation) o.quaternion.fromArray(n.rotation);
    if (n.scale) o.scale.fromArray(n.scale);
    return o;
  });
  json.nodes.forEach((n, i) => n.children?.forEach((c) => nodes[i].add(nodes[c])));
  const top = new Object3D();
  nodes.filter((n) => !n.parent).forEach((n) => top.add(n));
  top.updateMatrixWorld(true);
  return { nodes, top };
}

function skinned(points, joints, weights, matrices) {
  const p = new Vector3(), q = new Vector3(), res = new Float64Array(points.length);
  for (let i = 0; i < points.length / 3; i++) {
    q.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = weights[i * 4 + k];
      if (w) q.addScaledVector(p.fromArray(points, i * 3).applyMatrix4(matrices[joints[i * 4 + k]]), w);
    }
    q.toArray(res, i * 3);
  }
  return res;
}

function cut(points, index, z) {
  let low = Infinity, high = -Infinity, half = 0;
  for (let t = 0; t < index.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = index[t + e] * 3, b = index[t + ((e + 1) % 3)] * 3;
    const k = (z - points[a + 2]) / (points[b + 2] - points[a + 2]);
    if (!(k >= 0 && k <= 1)) continue;
    const y = points[a + 1] + k * (points[b + 1] - points[a + 1]);
    low = Math.min(low, y);
    high = Math.max(high, y);
    half = Math.max(half, Math.abs(points[a] + k * (points[b] - points[a])));
  }
  return { low, high, half };
}

function landmarks(points, index) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  points.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
  const height = max[1] - min[1];
  const soles = [];
  for (let i = 0; i < points.length; i += 3) if (points[i + 1] < min[1] + 0.05 * height) soles.push([points[i + 2], Math.abs(points[i])]);
  soles.sort((a, b) => a[0] - b[0]);
  let split = 1;
  for (let i = 1; i < soles.length; i++) if (soles[i][0] - soles[i - 1][0] > soles[split][0] - soles[split - 1][0]) split = i;
  const middle = (list, k) => (Math.min(...list.map((s) => s[k])) + Math.max(...list.map((s) => s[k]))) / 2;
  const back = soles.slice(0, split), front = soles.slice(split);
  const zb = middle(back, 0), zf = middle(front, 0), zm = (zb + zf) / 2;
  const { low, high, half } = cut(points, index, zm);
  return { height, ground: min[1], belly: low, heel: back[0][0], stance: (middle(back, 1) + middle(front, 1)) / 2, half,
    leg: low - min[1], y: [min[1], low, high, Math.max(max[1], high + 0.02 * height)], z: [min[2], zb, zm, zf, max[2]] };
}

function outline(points, index) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  points.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
  const height = max[1] - min[1], { low, high } = cut(points, index, (min[2] + max[2]) / 2);
  return { swims: true, height, ground: min[1], half: Math.max(-min[0], max[0]), long: max[2] - min[2], y: [Math.min(min[1], low - 0.02 * height), low, high, Math.max(max[1], high + 0.02 * height)], z: [min[2], max[2]] };
}

function along(v, from, to) {
  let i = 0;
  while (i < from.length - 2 && v > from[i + 1]) i++;
  return to[i] + ((v - from[i]) * (to[i + 1] - to[i])) / (from[i + 1] - from[i]);
}

function fit(p, from, to) {
  if (from.swims) return new Vector3((p.x * to.half) / from.half, along(p.y, from.y, to.y), along(p.z, from.z, to.z));
  const t = Math.min(1, Math.max(0, (p.y - from.belly * 0.75 - from.ground * 0.25) / (from.height * 0.15)));
  const wide = (to.stance / from.stance) * (1 - t) + (to.half / from.half) * t;
  return new Vector3(p.x * wide, along(p.y, from.y, to.y), along(p.z, from.z, to.z));
}

function weld(points, index) {
  const ids = new Map(), spots = [];
  const of = Array.from({ length: points.length / 3 }, (_, i) => {
    const p = V(points, i * 3), key = p.toArray().map((v) => v.toFixed(4)).join();
    if (!ids.has(key)) { ids.set(key, spots.length); spots.push(p); }
    return ids.get(key);
  });
  const near = spots.map(() => new Set());
  const join = (a, b) => { if (a !== b) { near[a].add(b); near[b].add(a); } };
  for (let t = 0; t < index.length; t += 3) for (let e = 0; e < 3; e++) join(of[index[t + e]], of[index[t + ((e + 1) % 3)]]);
  const spread = (list, ok) => { const seen = new Set(list); for (const i of seen) for (const j of near[i]) if (ok(j)) seen.add(j); return seen; };
  const shells = [], done = new Set();
  spots.forEach((_, i) => { if (!done.has(i)) { const shell = spread([i], () => true); shell.forEach((j) => done.add(j)); shells.push([...shell]); } });
  shells.sort((a, b) => b.length - a.length);
  const linked = [...shells[0]], anchors = [null];
  for (const shell of shells.slice(1)) {
    let gap = Infinity, pair;
    for (const a of shell) for (const b of linked) { const d = spots[a].distanceToSquared(spots[b]); if (d < gap) { gap = d; pair = [a, b]; } }
    join(...pair);
    anchors.push(pair[1]);
    linked.push(...shell);
  }
  const reach = (from) => {
    const far = spots.map(() => Infinity), open = new Set(from);
    for (const i of from) far[i] = 0;
    while (open.size) {
      let i = -1;
      for (const j of open) if (i < 0 || far[j] < far[i]) i = j;
      open.delete(i);
      for (const j of near[i]) { const d = far[i] + spots[i].distanceTo(spots[j]); if (d < far[j]) { far[j] = d; open.add(j); } }
    }
    return far;
  };
  return { of, spots, near, spread, shells, anchors, reach };
}

function findTail({ of, spots, near, spread, reach }, mark) {
  const far = reach(spots.flatMap((p, i) => (p.z > mark.z[3] ? [i] : [])));
  const end = Math.max(...far);
  let tail = [];
  for (let step = 1; step < 120; step++) {
    const t = end * (1 - step / 120), seen = new Set();
    for (let i = 0; i < spots.length; i++) {
      if (far[i] <= t || seen.has(i)) continue;
      const part = [...spread([i], (j) => far[j] > t)];
      part.forEach((j) => seen.add(j));
      const edge = part.filter((j) => [...near[j]].some((n) => far[n] <= t));
      const wide = Math.min(Math.max(...part.map((j) => Math.abs(spots[j].x))), Math.max(...edge.map((a) => Math.max(...edge.map((b) => spots[a].distanceTo(spots[b]))))) / 2);
      const long = Math.max(...part.map((j) => far[j])) - t;
      const low = Math.min(...part.map((j) => spots[j].y));
      const front = Math.max(...part.map((j) => spots[j].z));
      if (wide < mark.half * 0.53 && long > Math.max(wide * 2, mark.height * 0.07) && low > mark.ground + 0.03 * mark.height && front < mark.z[1] + 0.05 * mark.height && part.length > tail.length) tail = part;
    }
  }
  if (!tail.length) return null;
  const from = Math.min(...tail.map((i) => far[i])), to = Math.max(...tail.map((i) => far[i]));
  const along = new Map(tail.map((i) => [i, (far[i] - from) / (to - from)]));
  const spine = (f) => {
    const sum = new Vector3();
    let total = 0;
    for (const [i, k] of along) { const w = Math.exp(-(((k - f) / 0.12) ** 2)); sum.addScaledVector(spots[i], w); total += w; }
    return sum.divideScalar(total);
  };
  return { at: (i) => along.get(of[i]), has: (j) => along.has(j), spine, count: tail.length };
}

const LIMB = /^(FF|FFB|IKFrontLeg|IKBackLeg|(Front|Back)(Shoulder|Leg|UpperLeg|LowerLeg))\.[LR]$/;
const limbOf = (name) => (LIMB.test(name) ? `${/^(FFB|IKBack|Back)/.test(name) ? 'back' : 'front'}${name.at(-1)}` : null);
const ease = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

function findLegs(mesh, mark, tail) {
  const { spots, spread, reach } = mesh;
  const soles = spots.map((p) => (p.y < mark.ground + 0.05 * mark.height ? `${p.z < mark.z[2] ? 'back' : 'front'}${p.x > 0 ? 'L' : 'R'}` : null));
  const legs = {};
  for (const name of ['frontL', 'frontR', 'backL', 'backR']) {
    const start = soles.flatMap((v, i) => (v === name ? [i] : [])), sign = name.at(-1) === 'L' ? 1 : -1;
    let best = start, top = mark.ground + 0.05 * mark.height;
    for (let y = top; y < mark.belly + 0.12 * mark.height; y += 0.01 * mark.height) {
      const part = [...spread(start, (j) => spots[j].y < y && !tail?.has(j))];
      if (part.some((j) => (soles[j] && soles[j] !== name) || spots[j].x * sign < -0.1 * mark.stance || Math.abs(spots[j].z - (name.startsWith('back') ? mark.z[1] : mark.z[3])) > 0.38 * (mark.z[3] - mark.z[1]))) break;
      best = part;
      top = y;
    }
    const inside = new Set(best), far = reach(best), fade = Math.max(0.55 * (top - mark.ground), 0.16 * mark.height);
    legs[name] = { top, inside, hold: spots.map((p, i) => (inside.has(i) ? 1 : p.y < top - 0.02 * mark.height || tail?.has(i) ? 0 : ease(1 - far[i] / fade) * ease((p.x * sign) / (0.7 * mark.stance)))) };
  }
  return legs;
}

function settle({ joints, weights }, mesh, donor, mark, legs, tail) {
  const { of, spots, near, shells, anchors } = mesh, names = donor.bones.map((b) => b.name), limbs = names.map(limbOf);
  const body = { front: names.indexOf('Torso3'), back: names.indexOf('Back') };
  const sums = spots.map(() => new Map()), first = new Map();
  of.forEach((j, i) => { if (!first.has(j)) first.set(j, i); });
  first.forEach((i, j) => { for (let k = 0; k < 4; k++) if (weights[i * 4 + k]) sums[j].set(joints[i * 4 + k], weights[i * 4 + k]); });
  sums.forEach((sum, j) => {
    if (tail?.has(j)) return;
    const own = Object.keys(legs).reduce((a, b) => (legs[b].hold[j] > legs[a].hold[j] ? b : a));
    let lost = 0, rest = 0;
    for (const [b, w] of sum) {
      if (!limbs[b]) { rest += w; continue; }
      const kept = limbs[b] === own ? w * legs[own].hold[j] : 0;
      lost += w - kept;
      if (kept) sum.set(b, kept); else sum.delete(b);
    }
    if (!lost) return;
    if (rest > 0.05) { for (const [b, w] of sum) if (!limbs[b]) sum.set(b, w * (1 + lost / rest)); } else { const b = body[spots[j].z < mark.z[2] ? 'back' : 'front']; sum.set(b, (sum.get(b) ?? 0) + lost); }
  });
  let now = sums;
  const size = 0.05 * mark.height;
  for (let turn = 0; turn < 6; turn++) {
    now = now.map((sum, j) => {
      const mix = new Map(sum);
      let total = 1;
      for (const n of near[j]) {
        const w = Math.exp(-((spots[j].distanceTo(spots[n]) / size) ** 2));
        total += w;
        for (const [b, v] of now[n]) mix.set(b, (mix.get(b) ?? 0) + v * w);
      }
      mix.forEach((v, b) => mix.set(b, v / total));
      return mix;
    });
  }
  shells.forEach((shell, k) => {
    if (!k) return;
    const span = [0, 1, 2].map((c) => { const v = shell.map((j) => spots[j].getComponent(c)); return Math.max(...v) - Math.min(...v); });
    if (Math.hypot(...span) < 0.14 * mark.height && !shell.some((j) => tail?.has(j) || Object.values(legs).some((l) => l.inside.has(j)))) shell.forEach((j) => { now[j] = now[anchors[k]]; });
  });
  return pack(now, of);
}

function pack(sums, of) {
  const joints = new Uint16Array(of.length * 4), weights = new Float32Array(joints.length);
  const packed = sums.map((sum) => { const best = [...sum].filter(([, w]) => w > 1e-3).sort((a, b) => b[1] - a[1]).slice(0, 4), total = best.reduce((t, [, w]) => t + w, 0); return best.map(([b, w]) => [b, w / total]); });
  of.forEach((j, i) => packed[j].forEach(([b, w], k) => { joints[i * 4 + k] = b; weights[i * 4 + k] = w; }));
  return { joints, weights };
}

function wave({ of, spots }, donor, mark) {
  const parent = donor.bones.map((b) => donor.bones.indexOf(b.parent)), fin = donor.bones.map((b) => /^(Bone|Fin)/.test(b.name));
  const steps = 60, table = Array.from({ length: steps + 1 }, () => new Map());
  const at = (z, m) => (z - m.z[0]) / (m.z[1] - m.z[0]);
  for (let i = 0; i < donor.points.length / 3; i++) {
    const f = at(donor.points[i * 3 + 2], donor.mark);
    table.forEach((sum, s) => {
      const near = Math.exp(-(((s / steps - f) / 0.05) ** 2));
      if (near > 1e-4) for (let k = 0; k < 4; k++) { const w = donor.weights[i * 4 + k]; if (!w) continue; let b = donor.joints[i * 4 + k]; if (fin[b]) b = parent[b]; sum.set(b, (sum.get(b) ?? 0) + w * near); }
    });
  }
  table.forEach((sum) => { const total = [...sum.values()].reduce((a, b) => a + b, 0); sum.forEach((w, b) => sum.set(b, w / total)); });
  return pack(spots.map((p) => {
    const x = Math.min(1, Math.max(0, at(p.z, mark))) * steps, k = Math.min(steps - 1, Math.floor(x)), sum = new Map();
    [[k, 1 - (x - k)], [k + 1, x - k]].forEach(([n, f]) => table[n].forEach((w, b) => sum.set(b, (sum.get(b) ?? 0) + w * f)));
    return sum;
  }), of);
}

function middle(points, z, long) {
  let sum = 0, total = 0;
  for (let i = 0; i < points.length; i += 3) { const w = Math.exp(-(((points[i + 2] - z) / (0.06 * long)) ** 2)); sum += points[i] * w; total += w; }
  return total > 1e-6 ? sum / total : 0;
}

function weigh(points, donor, mark, tail) {
  const names = donor.bones.map((b) => b.name);
  const chain = names.flatMap((n, i) => (n.startsWith('Tail') ? [i] : []));
  const root = names.indexOf('Back');
  const tris = [];
  for (let t = 0; t < donor.index.length; t += 3) {
    const i = [0, 1, 2].map((k) => donor.index[t + k]);
    const q = i.map((v) => V(donor.points, v * 3));
    const c = q[0].clone().add(q[1]).add(q[2]).divideScalar(3);
    const tail = i.some((v) => [0, 1, 2, 3].some((k) => donor.weights[v * 4 + k] > 0.5 && names[donor.joints[v * 4 + k]].startsWith('Tail')));
    tris.push({ i, q, c, tail, r: Math.max(...q.map((v) => v.distanceTo(c))) });
  }
  const joints = new Uint16Array((points.length / 3) * 4), weights = new Float32Array(joints.length);
  const tri = new Triangle(), hit = new Vector3(), best = new Vector3(), bary = new Vector3(), memo = new Map();
  for (let i = 0; i < points.length / 3; i++) {
    const p = V(points, i * 3), f = chain.length ? tail?.at(i) : undefined;
    if (f !== undefined) {
      const x = Math.min(f * chain.length + 0.5, chain.length), k = Math.floor(x);
      [[k ? chain[k - 1] : root, 1 - (x - k)], [chain[k], x - k]].forEach(([j, w], n) => { if (w > 0) { joints[i * 4 + n] = j; weights[i * 4 + n] = w; } });
      continue;
    }
    const key = p.toArray().map((v) => v.toFixed(5)).join();
    if (!memo.has(key)) {
      const u = fit(p, mark, donor.mark);
      const low = p.y < mark.belly;
      const side = Math.abs(u.x) > donor.mark.stance * (low ? 0.05 : 0.3) ? Math.sign(u.x) : 0;
      const fits = (t) => mark.swims || (!t.tail && !(low && p.z > mark.z[2] !== t.c.z > donor.mark.z[2]) && !(side && t.c.x * side < -donor.mark.stance * 0.05));
      let near = Infinity, from;
      for (const t of tris) {
        if (!fits(t) || u.distanceTo(t.c) - t.r > near) continue;
        tri.set(...t.q).closestPointToPoint(u, hit);
        const d = hit.distanceTo(u);
        if (d < near) { near = d; from = t; best.copy(hit); }
      }
      tri.set(...from.q).getBarycoord(best, bary);
      const sum = new Map();
      bary.toArray().forEach((b, k) => { for (let j = 0; j < 4; j++) { const o = from.i[k] * 4 + j; if (donor.weights[o]) sum.set(donor.joints[o], (sum.get(donor.joints[o]) ?? 0) + b * donor.weights[o]); } });
      const top = [...sum].filter(([, w]) => w > 1e-3).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = top.reduce((s, [, w]) => s + w, 0);
      memo.set(key, top.map(([j, w]) => [j, w / total]));
    }
    memo.get(key).forEach(([j, w], k) => { joints[i * 4 + k] = j; weights[i * 4 + k] = w; });
  }
  return { joints, weights };
}

function rig(id, from) {
  const donorGlb = readGlb(`${WORK}/${from}.glb`), glb = readGlb(`${WORK}/${id}.glb`);
  const dj = donorGlb.json, json = structuredClone(glb.json);
  const held = json.nodes.findIndex((n) => n.mesh !== undefined);
  if (json.animations || json.nodes.length !== 1 || json.meshes[0].primitives.length !== 1 || json.nodes[held].rotation || json.nodes[held].scale) throw new Error(`${id}: needs one plain unrigged mesh`);

  const data = (g, i) => readAccessor(g, i).data;
  const dp = dj.meshes[0].primitives[0], skin = dj.skins[0];
  const { nodes, top } = tree(dj);
  const bones = skin.joints.map((j) => nodes[j]);
  const binds = data(donorGlb, skin.inverseBindMatrices);
  const inverse = bones.map((_, i) => new Matrix4().fromArray(binds, i * 16));
  const pose = (bind) => bones.map((b, i) => new Matrix4().multiplyMatrices(b.matrixWorld, bind[i]));
  const head = bones.findIndex((b) => b.name === 'Head');
  const donor = { bones, index: data(donorGlb, dp.indices), joints: data(donorGlb, dp.attributes.JOINTS_0).map((j) => (bones[j].name.startsWith('Ear') ? head : j)), weights: data(donorGlb, dp.attributes.WEIGHTS_0) };
  const raw = data(donorGlb, dp.attributes.POSITION);
  donor.points = skinned(raw, donor.joints, donor.weights, pose(inverse));
  const swims = !nodes.some((n) => n.name === LEGS[0][0]), measure = swims ? outline : landmarks;
  donor.mark = measure(donor.points, donor.index);

  const prim = json.meshes[0].primitives[0];
  const points = Float32Array.from(data(glb, prim.attributes.POSITION));
  const shift = json.nodes[held].translation ?? [0, 0, 0];
  points.forEach((v, i) => { points[i] = v + shift[i % 3]; });
  const index = data(glb, prim.indices);
  const mark = measure(points, index);
  const mesh = weld(points, index);
  const tail = swims ? null : findTail(mesh, mark);
  const flat = bones.some((b) => /Flipper/.test(b.name));
  const { joints, weights } = swims && !flat ? wave(mesh, donor, mark) : swims ? weigh(points, donor, mark, tail) : settle(weigh(points, donor, mark, tail), mesh, donor, mark, findLegs(mesh, mark, tail), tail);
  const stubby = (m) => (m.leg / (m.z[3] - m.z[1])) * Math.min(1, m.stance / m.half + 0.4), short = swims ? 1 : stubby(mark) / stubby(donor.mark);
  const stride = Math.min(1, Math.max(0.45, 0.25 + 0.75 * short));
  const step = swims ? mark.long / donor.mark.long : mark.leg / donor.mark.leg;

  const rest = nodes.map((n) => ({ p: n.position.clone(), q: n.quaternion.clone() }));
  const spots = bones.map((b) => fit(new Vector3().setFromMatrixPosition(b.matrixWorld), donor.mark, mark));
  const chain = bones.flatMap((b, i) => (b.name.startsWith('Tail') ? [i] : []));
  if (swims && !flat) spots.forEach((p) => { p.x += middle(points, p.z, mark.long); });
  let sway = 0.6;
  if (tail && chain.length) {
    const spot = (j) => new Vector3().setFromMatrixPosition(bones[j].matrixWorld);
    const turned = spot(chain.at(-1)).sub(spot(chain[0])).angleTo(tail.spine(1).sub(tail.spine(0)));
    if (turned > 0.4) sway = Math.max(0.3, 0.6 - turned / (Math.PI / 2));
    chain.forEach((j, k) => spots[j].copy(tail.spine(k / chain.length)));
  }
  bones.forEach((b, i) => {
    b.position.copy(spots[i]).applyMatrix4(b.parent.matrixWorld.clone().invert());
    b.updateMatrixWorld(true);
  });
  const placed = nodes.map((n) => n.position.clone());
  const bind = bones.map((b) => b.matrixWorld.clone().invert());
  const named = (n) => nodes.findIndex((b) => b.name === n);
  const feet = (swims ? [] : LEGS).map(([f, l]) => {
    const foot = named(f), leg = nodes[named(l)];
    return { foot, leg, off: new Vector3().setFromMatrixPosition(nodes[foot].matrixWorld).applyMatrix4(leg.matrixWorld.clone().invert()) };
  });
  const body = named('Body');
  const has = (js, ws, re) => Array.from({ length: js.length / 4 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + (re.test(bones[js[i * 4 + k]].name) ? ws[i * 4 + k] : 0), 0) > 0.5);
  const lowest = (pts, on) => { let y = Infinity; for (let i = 0; i < on.length; i++) if (on[i]) y = Math.min(y, pts[i * 3 + 1]); return y; };
  const FOOT = /^(FF|IK|FrontLowerLeg|BackLowerLeg)/, HEAD = /^(Head|Neck)/, LIMP = /^(?!Head|Neck)/;
  const edges = [];
  for (let t = 0; t < index.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = index[t + e] * 3, b = index[t + ((e + 1) % 3)] * 3, l = V(points, a).distanceTo(V(points, b));
    if (l > mark.height * 0.01) edges.push([a, b, l]);
  }

  const parts = [glb.bin];
  let size = glb.bin.length;
  const add = (bytes, accessor) => {
    const pad = (4 - (size % 4)) % 4;
    parts.push(Buffer.alloc(pad), Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    json.bufferViews.push({ buffer: 0, byteOffset: size + pad, byteLength: bytes.byteLength });
    size += pad + bytes.byteLength;
    return json.accessors.push({ bufferView: json.bufferViews.length - 1, ...accessor }) - 1;
  };
  const range = (d, n) => ({ min: Array.from({ length: n }, (_, k) => d.reduce((m, v, i) => (i % n === k ? Math.min(m, v) : m), Infinity)), max: Array.from({ length: n }, (_, k) => d.reduce((m, v, i) => (i % n === k ? Math.max(m, v) : m), -Infinity)) });
  const count = points.length / 3;
  prim.attributes.POSITION = add(points, { componentType: 5126, count, type: 'VEC3', ...range(points, 3) });
  prim.attributes.JOINTS_0 = add(joints, { componentType: 5123, count, type: 'VEC4' });
  prim.attributes.WEIGHTS_0 = add(weights, { componentType: 5126, count, type: 'VEC4' });

  const grown = dj.nodes.map((n, i) => (bones.includes(nodes[i]) ? { ...n, translation: placed[i].toArray() } : n));
  const drop = dj.nodes.findIndex((n) => n.mesh !== undefined);
  const move = (i) => (i > drop ? i : i + 1);
  json.nodes = [{ name: json.nodes[0].name, mesh: 0, skin: 0 }, ...grown.filter((_, i) => i !== drop).map((n) => (n.children ? { ...n, children: n.children.map(move) } : n))];
  json.scenes = [{ ...json.scenes[0], nodes: [0, ...dj.scenes[0].nodes.filter((i) => i !== drop).map(move)] }];
  json.skins = [{ name: skin.name, joints: skin.joints.map(move), inverseBindMatrices: add(Float32Array.from(bind.flatMap((m) => m.elements)), { componentType: 5126, count: bind.length, type: 'MAT4' }) }];

  const kept = new Map();
  const copy = (i) => {
    if (!kept.has(i)) { const { bufferView, byteOffset, ...rest } = dj.accessors[i]; kept.set(i, add(Float32Array.from(data(donorGlb, i)), rest)); }
    return kept.get(i);
  };
  const report = [];
  json.animations = dj.animations.map((clip) => {
    const tracks = clip.channels.map((c) => {
      const s = clip.samplers[c.sampler], turn = c.target.path === 'rotation';
      const times = data(donorGlb, s.input), values = data(donorGlb, s.output);
      const Track = turn ? QuaternionKeyframeTrack : VectorKeyframeTrack;
      return { c, s, turn, node: c.target.node, read: new Track('t', Array.from(times), Array.from(values)).createInterpolant() };
    });
    const longest = tracks.reduce((a, b) => (dj.accessors[b.s.input].count > dj.accessors[a.s.input].count ? b : a)).s.input;
    const times = data(donorGlb, longest);
    const neck = tracks.filter((t) => t.turn && /^(Neck\d|Head)$/.test(nodes[t.node].name));
    const share = (t, bend, tilt) => (neck.includes(t) ? bend : t.node === body ? tilt : nodes[t.node].name.startsWith('Tail') ? sway : limbOf(nodes[t.node].name) ? stride : 1);
    const fall = clip.name === 'Death';
    const onDonor = has(donor.joints, donor.weights, fall ? LIMP : FOOT), on = has(joints, weights, fall ? LIMP : FOOT), face = has(joints, weights, HEAD);

    const set = (time, base, scale, bend = 1, tilt = 1) => {
      nodes.forEach((n, i) => { n.position.copy(base[i]); n.quaternion.copy(rest[i].q); });
      for (const t of tracks) {
        const v = t.read.evaluate(time), n = nodes[t.node];
        if (!t.turn) n.position.copy(base[t.node]).addScaledVector(V(v).sub(rest[t.node].p), scale);
        else { n.quaternion.fromArray(v); const k = share(t, bend, tilt); if (k < 1) n.quaternion.copy(rest[t.node].q).slerp(new Quaternion().fromArray(v), k); }
      }
      top.updateMatrixWorld(true);
    };
    const glue = () => feet.forEach(({ foot, leg, off }) => {
      const n = nodes[foot];
      n.position.copy(off).applyMatrix4(leg.matrixWorld).applyMatrix4(n.parent.matrixWorld.clone().invert());
      n.updateMatrixWorld(true);
    });
    const donorHead = has(donor.joints, donor.weights, HEAD);
    let floor = 0;
    const want = swims ? [] : Array.from(times, (time) => {
      set(time, rest.map((r) => r.p), 1);
      const pts = skinned(raw, donor.joints, donor.weights, pose(inverse));
      floor = Math.min(floor, lowest(pts, donorHead) - donor.mark.ground);
      const y = (lowest(pts, onDonor) - donor.mark.ground) * step;
      return mark.ground + (fall ? Math.max(y, -0.01 * mark.height) : y);
    });
    floor = floor * step + mark.ground - 0.005 * mark.height;
    const span = times.at(-1) - times[0], known = new Map();
    const lifts = (tilt) => {
      if (known.has(tilt)) return known.get(tilt);
      const raw = Array.from(times, (time, i) => { set(time, placed, step, 1, tilt); glue(); return want[i] - lowest(skinned(points, joints, weights, pose(bind)), on); });
      const loop = !fall && Math.abs(raw[0] - raw.at(-1)) < 0.01 * mark.height;
      const calm = raw.map((_, i) => {
        let sum = 0, total = 0;
        raw.forEach((v, j) => {
          if (loop && j === raw.length - 1) return;
          const gap = Math.abs(times[i] - times[j]), w = Math.exp(-(((loop ? Math.min(gap, span - gap) : gap) / SOFT) ** 2) / 2);
          sum += w * v; total += w;
        });
        return sum / total;
      });
      known.set(tilt, calm);
      return calm;
    };
    const run = (bend, tilt, each) => (swims ? times : lifts(tilt)).forEach((lift, i) => {
      set(times[i], placed, step, bend, tilt);
      if (swims) return each(i, skinned(points, joints, weights, pose(bind)));
      glue();
      const n = nodes[body], world = new Vector3().setFromMatrixPosition(n.matrixWorld);
      world.y += lift;
      n.position.copy(world.applyMatrix4(n.parent.matrixWorld.clone().invert()));
      top.updateMatrixWorld(true);
      glue();
      each(i, skinned(points, joints, weights, pose(bind)));
    });
    const clear = (bend, tilt) => { let y = Infinity; run(bend, tilt, (_, pts) => { y = Math.min(y, lowest(pts, face)); }); return y >= floor; };
    const most = (ok, lo) => { let hi = 1; for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; } return lo; };
    let bend = 1, tilt = 1;
    if (!swims && !fall && !clear(1, 1)) {
      if (clear(0.3, 1)) bend = most((k) => clear(k, 1), 0.3);
      else { bend = 0.3; tilt = most((k) => clear(bend, k), 0); }
    }
    const moved = swims ? [] : [body, ...feet.map((f) => f.foot)];
    const baked = new Map(moved.map((n) => [n, new Float32Array(times.length * 3)]));
    const stretch = [];
    let under = Infinity;
    run(bend, tilt, (i, pts) => {
      for (const [n, v] of baked) nodes[n].position.toArray(v, i * 3);
      under = Math.min(under, pts.reduce((m, v, k) => (k % 3 === 1 ? Math.min(m, v) : m), Infinity));
      for (const [a, b, l] of edges) { const k = V(pts, a).distanceTo(V(pts, b)) / l; stretch.push(Math.max(k, 1 / Math.max(k, 0.01))); }
    });
    stretch.sort((a, b) => a - b);
    const slip = Math.max(0, ...feet.map(({ foot }) => { const v = baked.get(foot), r = range(v, 3); return Math.hypot(r.max[0] - r.min[0], r.max[1] - r.min[1]) * 100; }));
    report.push(`  ${clip.name.padEnd(20)} stretch p99 ${stretch[Math.floor(stretch.length * 0.99)].toFixed(2)} max ${stretch.at(-1).toFixed(1)}  feet travel ${(slip / mark.height).toFixed(2)}  lowest ${((under - mark.ground) / mark.height).toFixed(2)}${bend < 1 ? `  neck ${bend.toFixed(2)}` : ''}${tilt < 1 ? `  tilt ${tilt.toFixed(2)}` : ''}`);

    const samplers = [], channels = [];
    const put = (node, path, input, output) => { samplers.push({ input, output, interpolation: 'LINEAR' }); channels.push({ sampler: samplers.length - 1, target: { node: move(node), path } }); };
    for (const t of tracks) {
      if (baked.has(t.node) && !t.turn) continue;
      const values = data(donorGlb, t.s.output);
      const k = share(t, bend, tilt);
      let output;
      if (t.turn && k === 1) output = copy(t.s.output);
      else {
        const v = new Float32Array(values.length);
        if (t.turn) for (let i = 0; i < v.length; i += 4) rest[t.node].q.clone().slerp(new Quaternion().fromArray(values, i), k).toArray(v, i);
        else for (let i = 0; i < v.length; i += 3) placed[t.node].clone().addScaledVector(V(values, i).sub(rest[t.node].p), step).toArray(v, i);
        output = add(v, { componentType: 5126, count: values.length / (t.turn ? 4 : 3), type: t.turn ? 'VEC4' : 'VEC3' });
      }
      put(t.node, t.c.target.path, copy(t.s.input), output);
    }
    for (const [n, v] of baked) put(n, 'translation', copy(longest), add(v, { componentType: 5126, count: times.length, type: 'VEC3' }));
    return { name: clip.name, samplers, channels };
  });

  json.buffers = [{ byteLength: size }];
  const path = out ? `${out}/${id.replace('/', '__')}.glb` : `${WORK}/${id}.glb`;
  writeGlb(path, json, Buffer.concat(parts), writeFileSync);
  console.log(`${id} < ${from}${tail ? `  tail of ${tail.count} points, sway ${sway.toFixed(2)}` : '  no tail'}  stride ${stride.toFixed(2)}\n${report.join('\n')}`);
}

for (let i = 0; i < args.length; i += 2) rig(args[i], args[i + 1]);
