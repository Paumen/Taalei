import { writeFileSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readGlb, writeGlb, multiplyMatrix, nodeMatrix, IDENTITY_MATRIX } from '../../catalog/tools/glb.mjs';

const HELP = `smoke.mjs: give every smoke column in kits/workfiles the same shape and motion data,
placed by its group node, so tools/anims/share.mjs can store that data once.
  node tools/anims/smoke.mjs [--dry] [files]
Every column takes the puff shape of fs-town/chimney-pipe-anim, stored indexed, with the normals of its rig. Smoke_funnel* columns
move as ken-water/boat-tug-b-anim, every other Smoke_* column as fs-town/chimney-pipe-anim; each motion
keeps only the keys that linear interpolation cannot rebuild. A column keeps its own rest shape,
colours, colour fades, material and loop length, and gets its own bind matrices so it moves as its
rig. Prints how far each column moved from its old look.`;

const args = process.argv.slice(2);
if (args.includes('--help')) { console.log(HELP); process.exit(0); }
const dry = args.includes('--dry');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const WORK = join(ROOT, 'kits/workfiles');
const RIGS = { funnel: ['ken-water/boat-tug-b-anim.glb', 'Smoke_funnel', false], chimney: ['fs-town/chimney-pipe-anim.glb', 'Smoke_chimney', true] };

const COMPONENT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const PARTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function values({ json, bin }, index) {
  const a = json.accessors[index];
  const width = PARTS[a.type];
  const read = (viewIndex, offset, Type, count, w) => {
    const v = json.bufferViews[viewIndex];
    const step = v.byteStride ?? w * Type.BYTES_PER_ELEMENT;
    const out = new Float64Array(count * w);
    for (let i = 0; i < count; i++) {
      const row = new Type(bin.buffer.slice(bin.byteOffset + (v.byteOffset ?? 0) + offset + i * step, bin.byteOffset + (v.byteOffset ?? 0) + offset + i * step + w * Type.BYTES_PER_ELEMENT));
      for (let k = 0; k < w; k++) out[i * w + k] = row[k];
    }
    return out;
  };
  const out = a.bufferView === undefined ? new Float64Array(a.count * width) : read(a.bufferView, a.byteOffset ?? 0, COMPONENT[a.componentType], a.count, width);
  if (a.sparse) {
    const { count, indices, values: vals } = a.sparse;
    const at = read(indices.bufferView, indices.byteOffset ?? 0, COMPONENT[indices.componentType], count, 1);
    const v = read(vals.bufferView, vals.byteOffset ?? 0, COMPONENT[a.componentType], count, width);
    for (let i = 0; i < count; i++) for (let k = 0; k < width; k++) out[at[i] * width + k] = v[i * width + k];
  }
  return out;
}

function sample(times, data, width, t, rotation) {
  if (t <= times[0]) return Array.from(data.subarray(0, width));
  const last = times.length - 1;
  if (t >= times[last]) return Array.from(data.subarray(last * width, last * width + width));
  let i = 0;
  while (times[i + 1] < t) i++;
  const f = (t - times[i]) / (times[i + 1] - times[i]);
  const a = data.subarray(i * width, i * width + width);
  const b = data.subarray((i + 1) * width, (i + 1) * width + width);
  if (!rotation) return Array.from(a, (x, k) => x + (b[k] - x) * f);
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = d < 0 ? -1 : 1;
  d *= s;
  if (d > 0.9995) { const q = Array.from(a, (x, k) => x + (s * b[k] - x) * f); const l = Math.hypot(...q); return q.map((x) => x / l); }
  const th = Math.acos(d);
  const wa = Math.sin((1 - f) * th) / Math.sin(th), wb = Math.sin(f * th) / Math.sin(th) * s;
  return Array.from(a, (x, k) => x * wa + b[k] * wb);
}

function columns(glb) {
  const { json } = glb;
  const parent = [];
  json.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => { parent[c] = i; }));
  return json.nodes.flatMap((node, meshNode) => {
    const m = node.name?.match(/^(Smoke_.+)_mesh$/);
    if (!m || node.mesh === undefined || node.skin === undefined) return [];
    const group = json.nodes.findIndex((n) => n.name === m[1]);
    const joints = json.skins[node.skin].joints;
    const puff = new Map(joints.map((j) => [j, Number(json.nodes[j].name.match(/_puff_(\d+)$/)[1])]));
    const channels = [];
    json.animations.forEach((a, ai) => a.channels.forEach((c) => {
      if (puff.has(c.target.node)) channels.push({ a: ai, c, key: `${puff.get(c.target.node)}.${c.target.path}` });
      else if (c.target.node === meshNode && c.target.path === 'weights') channels.push({ a: ai, c, key: 'weights' });
    }));
    return [{ name: m[1], meshNode, group, groupParent: parent[group], joints, puff, channels }];
  });
}

function points(glb, col, phase, local) {
  const { json } = glb;
  const node = json.nodes[col.meshNode];
  const prim = json.meshes[node.mesh].primitives[0];
  const pos = values(glb, prim.attributes.POSITION);
  const joint = values(glb, prim.attributes.JOINTS_0);
  const weight = values(glb, prim.attributes.WEIGHTS_0);
  const ibm = values(glb, json.skins[node.skin].inverseBindMatrices);
  const anim = new Map(col.channels.map(({ a, c, key }) => {
    const s = json.animations[a].samplers[c.sampler];
    const times = values(glb, s.input);
    return [key, { times, data: values(glb, s.output), width: key === 'weights' ? json.meshes[node.mesh].weights.length : { translation: 3, rotation: 4, scale: 3 }[c.target.path] }];
  }));
  const at = (key, fallback) => {
    const ch = anim.get(key);
    if (!ch || phase === null) return fallback;
    return sample(ch.times, ch.data, ch.width, phase * ch.times[ch.times.length - 1], key.endsWith('rotation'));
  };
  const top = local ? local : nodeMatrix(json.nodes[col.group]);
  const mats = col.joints.map((j, k) => {
    const n = json.nodes[j];
    const p = col.puff.get(j);
    const m = nodeMatrix({ translation: at(`${p}.translation`, n.translation), rotation: at(`${p}.rotation`, n.rotation), scale: at(`${p}.scale`, n.scale) });
    return multiplyMatrix(multiplyMatrix(top, m), Array.from(ibm.subarray(k * 16, k * 16 + 16)));
  });
  const morph = at('weights', json.meshes[node.mesh].weights ?? []);
  const targets = (prim.targets ?? []).map((t) => (t.POSITION === undefined ? null : values(glb, t.POSITION)));
  const out = new Float64Array(pos.length);
  for (let v = 0; v < pos.length / 3; v++) {
    const p = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
    targets.forEach((d, k) => { if (d && morph[k]) for (let i = 0; i < 3; i++) p[i] += morph[k] * d[v * 3 + i]; });
    for (let w = 0; w < 4; w++) {
      const wt = weight[v * 4 + w] / (json.accessors[prim.attributes.WEIGHTS_0].componentType === 5121 ? 255 : json.accessors[prim.attributes.WEIGHTS_0].componentType === 5123 ? 65535 : 1);
      if (!wt) continue;
      const m = mats[joint[v * 4 + w]];
      for (let i = 0; i < 3; i++) out[v * 3 + i] += wt * (m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]);
    }
  }
  if (prim.indices === undefined) return out;
  const idx = values(glb, prim.indices);
  return Float64Array.from({ length: idx.length * 3 }, (_, i) => out[idx[Math.floor(i / 3)] * 3 + (i % 3)]);
}

function invert(m) {
  const r = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
  const det = r[0] * (r[4] * r[8] - r[5] * r[7]) - r[1] * (r[3] * r[8] - r[5] * r[6]) + r[2] * (r[3] * r[7] - r[4] * r[6]);
  const c = [
    (r[4] * r[8] - r[5] * r[7]) / det, (r[2] * r[7] - r[1] * r[8]) / det, (r[1] * r[5] - r[2] * r[4]) / det,
    (r[5] * r[6] - r[3] * r[8]) / det, (r[0] * r[8] - r[2] * r[6]) / det, (r[2] * r[3] - r[0] * r[5]) / det,
    (r[3] * r[7] - r[4] * r[6]) / det, (r[1] * r[6] - r[0] * r[7]) / det, (r[0] * r[4] - r[1] * r[3]) / det,
  ];
  const t = [0, 1, 2].map((i) => -(c[i * 3] * m[12] + c[i * 3 + 1] * m[13] + c[i * 3 + 2] * m[14]));
  return [c[0], c[3], c[6], 0, c[1], c[4], c[7], 0, c[2], c[5], c[8], 0, t[0], t[1], t[2], 1];
}

function affine(from, to, idx) {
  const m = [...IDENTITY_MATRIX];
  for (let k = 0; k < 3; k++) {
    const A = Array.from({ length: 4 }, () => [0, 0, 0, 0]), b = [0, 0, 0, 0];
    for (const i of idx) {
      const x = [from[i * 3], from[i * 3 + 1], from[i * 3 + 2], 1];
      for (let r = 0; r < 4; r++) { b[r] += x[r] * to[i * 3 + k]; for (let c = 0; c < 4; c++) A[r][c] += x[r] * x[c]; }
    }
    for (let i = 0; i < 4; i++) {
      let p = i;
      for (let r = i + 1; r < 4; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
      [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
      for (let r = 0; r < 4; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c < 4; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
    }
    [0, 1, 2, 3].forEach((c) => { m[c * 4 + k] = b[c] / A[c][c]; });
  }
  return m;
}

function addAccessor(json, parts, size, data, type) {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const pad = (4 - (size.n % 4)) % 4;
  if (pad) { parts.push(Buffer.alloc(pad)); size.n += pad; }
  parts.push(bytes);
  json.bufferViews.push({ buffer: 0, byteOffset: size.n, byteLength: bytes.length, ...(type === 'VEC3' && { target: 34962 }) });
  size.n += bytes.length;
  const width = PARTS[type];
  const accessor = { bufferView: json.bufferViews.length - 1, componentType: 5126, count: data.length / width, type };
  if (type === 'VEC3') {
    accessor.min = [0, 1, 2].map((k) => { let v = Infinity; for (let i = k; i < data.length; i += 3) v = Math.min(v, data[i]); return v; });
    accessor.max = [0, 1, 2].map((k) => { let v = -Infinity; for (let i = k; i < data.length; i += 3) v = Math.max(v, data[i]); return v; });
  }
  json.accessors.push(accessor);
  return json.accessors.length - 1;
}

function addTyped(json, parts, size, data) {
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const pad = (4 - (size.n % 4)) % 4;
  if (pad) { parts.push(Buffer.alloc(pad)); size.n += pad; }
  parts.push(bytes);
  json.bufferViews.push({ buffer: 0, byteOffset: size.n, byteLength: bytes.length });
  size.n += bytes.length;
  return json.bufferViews.length - 1;
}

const TYPED = Object.fromEntries(Object.entries(COMPONENT).map(([k, T]) => [T.name, Number(k)]));

function addValues(json, parts, size, a, data) {
  const Type = COMPONENT[a.componentType];
  const out = { componentType: a.componentType, count: data.length / PARTS[a.type], type: a.type, ...(a.normalized && { normalized: true }) };
  out.bufferView = addTyped(json, parts, size, Type.from(data));
  if (a.type === 'VEC3' && a.componentType === 5126) {
    out.min = [0, 1, 2].map((k) => { let v = Infinity; for (let i = k; i < data.length; i += 3) v = Math.min(v, Math.fround(data[i])); return v; });
    out.max = [0, 1, 2].map((k) => { let v = -Infinity; for (let i = k; i < data.length; i += 3) v = Math.max(v, Math.fround(data[i])); return v; });
  }
  json.accessors.push(out);
  return json.accessors.length - 1;
}

function addSparse(json, parts, size, a, data) {
  const w = PARTS[a.type];
  const at = [];
  for (let v = 0; v < data.length / w; v++) for (let k = 0; k < w; k++) if (data[v * w + k]) { at.push(v); break; }
  const vals = new (COMPONENT[a.componentType])(at.length * w);
  at.forEach((v, i) => { for (let k = 0; k < w; k++) vals[i * w + k] = data[v * w + k]; });
  const out = { componentType: a.componentType, count: data.length / w, type: a.type, ...(a.normalized && { normalized: true }) };
  if (at.length) out.sparse = { count: at.length, indices: { bufferView: addTyped(json, parts, size, Uint16Array.from(at)), componentType: TYPED.Uint16Array }, values: { bufferView: addTyped(json, parts, size, vals) } };
  json.accessors.push(out);
  return json.accessors.length - 1;
}

function vertexKeys(glb, prim) {
  const sources = [...Object.values(prim.attributes), ...(prim.targets ?? []).flatMap((t) => Object.values(t))].map((i) => [values(glb, i), PARTS[glb.json.accessors[i].type]]);
  const n = glb.json.accessors[prim.attributes.POSITION].count;
  return Array.from({ length: n }, (_, v) => sources.map(([d, w]) => Array.from(d.subarray(v * w, v * w + w)).join(',')).join('|'));
}

function weldMap(glb, prim) {
  const keys = vertexKeys(glb, prim);
  const first = new Map();
  const remap = keys.map((k, v) => { if (!first.has(k)) first.set(k, first.size); return first.get(k); });
  const rep = [];
  remap.forEach((r, v) => { if (rep[r] === undefined) rep[r] = v; });
  return { remap, rep };
}

function weld(glb, prim, map, parts, size) {
  const { json } = glb;
  const keys = vertexKeys(glb, prim);
  keys.forEach((k, v) => { if (k !== keys[map.rep[map.remap[v]]]) throw new Error(`weld: vertex ${v} differs from its twin`); });
  const pick = (i, sparse) => {
    const a = json.accessors[i];
    const w = PARTS[a.type];
    const d = values(glb, i);
    const out = new Float64Array(map.rep.length * w);
    map.rep.forEach((v, r) => { for (let k = 0; k < w; k++) out[r * w + k] = d[v * w + k]; });
    return sparse ? addSparse(json, parts, size, a, out) : addValues(json, parts, size, a, out);
  };
  for (const k of Object.keys(prim.attributes)) prim.attributes[k] = pick(prim.attributes[k], false);
  for (const t of prim.targets ?? []) for (const k of Object.keys(t)) t[k] = pick(t[k], true);
  prim.indices = addValues(json, parts, size, { componentType: 5123, type: 'SCALAR' }, Float64Array.from(map.remap));
}

const TOL = { translation: 0.004, rotation: 0.002, scale: 0.004, weights: 0.004 };

function reduce(times, data, width, path) {
  const range = Array.from({ length: width }, (_, k) => { let lo = Infinity, hi = -Infinity; for (let i = k; i < data.length; i += width) { lo = Math.min(lo, data[i]); hi = Math.max(hi, data[i]); } return hi - lo; });
  const tol = path === 'rotation' || path === 'weights' ? TOL[path] : TOL[path] * Math.max(...range, 1e-9);
  const keep = [0];
  let a = 0;
  const fits = (b) => {
    for (let i = a + 1; i < b; i++) {
      const span = times[b] - times[a];
      const t = span ? times[i] : times[a];
      const got = sample(Float64Array.of(times[a], times[b]), Float64Array.from([...data.subarray(a * width, a * width + width), ...data.subarray(b * width, b * width + width)]), width, t, path === 'rotation');
      const want = data.subarray(i * width, i * width + width);
      const s = path === 'rotation' && got.reduce((n, x, k) => n + x * want[k], 0) < 0 ? -1 : 1;
      if (got.some((x, k) => Math.abs(s * x - want[k]) > tol)) return false;
    }
    return times[b] > times[a] || b === a + 1;
  };
  for (let b = 2; b < times.length; b++) if (!fits(b)) { a = b - 1; keep.push(a); }
  keep.push(times.length - 1);
  const k = [...new Set(keep)];
  return { keep: k, times: Float64Array.from(k, (i) => times[i]), data: Float64Array.from(k.flatMap((i) => Array.from(data.subarray(i * width, i * width + width)))) };
}

const PHASES = [null, ...Array.from({ length: 12 }, (_, i) => i / 12)];

function fit(from, to) {
  const n = from.length / 3;
  const mean = (d) => [0, 1, 2].map((k) => { let s = 0; for (let i = 0; i < n; i++) s += d[i * 3 + k]; return s / n; });
  const mf = mean(from), mt = mean(to);
  let sxx = 0, sxz = 0, szx = 0, szz = 0;
  for (let i = 0; i < n; i++) {
    const fx = from[i * 3] - mf[0], fz = from[i * 3 + 2] - mf[2], tx = to[i * 3] - mt[0], tz = to[i * 3 + 2] - mt[2];
    sxx += fx * tx; sxz += fx * tz; szx += fz * tx; szz += fz * tz;
  }
  const yaw = Math.atan2(szx - sxz, sxx + szz);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const rot = (x, y, z) => [c * x + s * z, y, -s * x + c * z];
  let num = 0, den = 0;
  for (let i = 0; i < n * 3; i++) { num += (to[i] - mt[i % 3]) ** 2; den += (from[i] - mf[i % 3]) ** 2; }
  const scale = Math.sqrt(num / den);
  const rm = rot(...mf);
  return { yaw, scale, translation: [0, 1, 2].map((k) => mt[k] - scale * rm[k]) };
}

function copyAccessor(src, index, json, parts, size) {
  const a = src.json.accessors[index];
  const copyView = (vi) => {
    const v = src.json.bufferViews[vi];
    const bytes = src.bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    const pad = (4 - (size.n % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); size.n += pad; }
    parts.push(bytes);
    json.bufferViews.push({ ...v, buffer: 0, byteOffset: size.n });
    size.n += bytes.length;
    return json.bufferViews.length - 1;
  };
  const out = JSON.parse(JSON.stringify(a));
  if (a.bufferView !== undefined) out.bufferView = copyView(a.bufferView);
  if (a.sparse) { out.sparse.indices.bufferView = copyView(a.sparse.indices.bufferView); out.sparse.values.bufferView = copyView(a.sparse.values.bufferView); }
  json.accessors.push(out);
  return json.accessors.length - 1;
}

function prune(json, bin) {
  const used = new Set();
  for (const m of json.meshes ?? []) for (const p of m.primitives) {
    Object.values(p.attributes).forEach((i) => used.add(i));
    if (p.indices !== undefined) used.add(p.indices);
    for (const t of p.targets ?? []) Object.values(t).forEach((i) => used.add(i));
  }
  for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) used.add(s.inverseBindMatrices);
  for (const a of json.animations ?? []) for (const s of a.samplers) used.add(s.input).add(s.output);
  const usedSamplers = (a) => [...new Set(a.channels.map((c) => c.sampler))].sort((x, y) => x - y);
  for (const a of json.animations ?? []) {
    const keep = usedSamplers(a);
    const map = new Map(keep.map((s, i) => [s, i]));
    a.samplers = keep.map((s) => a.samplers[s]);
    a.channels.forEach((c) => { c.sampler = map.get(c.sampler); });
  }
  used.clear();
  for (const m of json.meshes ?? []) for (const p of m.primitives) {
    Object.values(p.attributes).forEach((i) => used.add(i));
    if (p.indices !== undefined) used.add(p.indices);
    for (const t of p.targets ?? []) Object.values(t).forEach((i) => used.add(i));
  }
  for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) used.add(s.inverseBindMatrices);
  for (const a of json.animations ?? []) for (const s of a.samplers) used.add(s.input).add(s.output);
  const order = json.accessors.map((_, i) => i).filter((i) => used.has(i));
  const amap = new Map(order.map((o, i) => [o, i]));
  const accessors = order.map((i) => json.accessors[i]);
  const views = new Set([...accessors.flatMap((a) => [a.bufferView, a.sparse?.indices.bufferView, a.sparse?.values.bufferView]), ...(json.images ?? []).map((im) => im.bufferView)].filter((v) => v !== undefined));
  const parts = [];
  let size = 0;
  const vmap = new Map();
  const bufferViews = [];
  json.bufferViews.forEach((v, i) => {
    if (!views.has(i)) return;
    const pad = (4 - (size % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); size += pad; }
    const bytes = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    parts.push(bytes);
    vmap.set(i, bufferViews.length);
    bufferViews.push({ ...v, buffer: 0, byteOffset: size });
    size += bytes.length;
  });
  for (const a of accessors) {
    if (a.bufferView !== undefined) a.bufferView = vmap.get(a.bufferView);
    if (a.sparse) { a.sparse.indices.bufferView = vmap.get(a.sparse.indices.bufferView); a.sparse.values.bufferView = vmap.get(a.sparse.values.bufferView); }
  }
  for (const im of json.images ?? []) if (im.bufferView !== undefined) im.bufferView = vmap.get(im.bufferView);
  for (const m of json.meshes ?? []) for (const p of m.primitives) {
    for (const k of Object.keys(p.attributes)) p.attributes[k] = amap.get(p.attributes[k]);
    if (p.indices !== undefined) p.indices = amap.get(p.indices);
    for (const t of p.targets ?? []) for (const k of Object.keys(t)) t[k] = amap.get(t[k]);
  }
  for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = amap.get(s.inverseBindMatrices);
  for (const a of json.animations ?? []) for (const s of a.samplers) { s.input = amap.get(s.input); s.output = amap.get(s.output); }
  json.accessors = accessors;
  json.bufferViews = bufferViews;
  json.buffers = [{ byteLength: size }];
  return { json, bin: Buffer.concat(parts) };
}

const rigs = Object.fromEntries(Object.entries(RIGS).map(([k, [file, name, ownTiming]]) => {
  const glb = readGlb(join(WORK, file));
  const col = columns(glb).find((c) => c.name === name);
  const node = glb.json.nodes[col.meshNode];
  const tracks = new Map(col.channels.map(({ a, c, key }) => {
    const s = glb.json.animations[a].samplers[c.sampler];
    const width = key === 'weights' ? glb.json.meshes[node.mesh].weights.length : PARTS[glb.json.accessors[s.output].type];
    const times = values(glb, s.input);
    const data = values(glb, s.output);
    const steps = Array.from(times.subarray(1), (t, i) => t - times[i]);
    const baked = steps.filter((d) => Math.abs(d - steps[0]) < 0.01 * steps[0]).length > 0.9 * steps.length;
    return [key, { ...(baked ? reduce(times, data, width, c.target.path) : { keep: Array.from(times, (_, i) => i), times, data }), count: times.length, interpolation: s.interpolation }];
  }));
  return [k, { file, glb, ownTiming, col, tracks }];
}));
const shape = rigs.chimney;
const shapePrim = shape.glb.json.meshes[shape.glb.json.nodes[shape.col.meshNode].mesh].primitives[0];
const welds = shapePrim.indices === undefined ? weldMap(shape.glb, shapePrim) : null;

const files = args.filter((a) => !a.startsWith('--')).map((f) => resolve(f));
const list = files.length ? files : execFileSync('grep', ['-rl', '--include=*.glb', 'Smoke_', WORK]).toString().trim().split('\n');

const spread = (pts) => { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < pts.length; i++) { lo[i % 3] = Math.min(lo[i % 3], pts[i]); hi[i % 3] = Math.max(hi[i % 3], pts[i]); } return Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]); };

for (const file of list.sort()) {
  const glb = readGlb(file);
  const cols = columns(glb);
  if (!cols.length) continue;
  const { json } = glb;
  const parts = [glb.bin];
  const size = { n: glb.bin.length };
  const report = [];
  for (const col of cols) {
    const rig = rigs[col.name.startsWith('Smoke_funnel') ? 'funnel' : 'chimney'];
    const src = rig.glb, rc = rig.col;
    const srcNode = src.json.nodes[rc.meshNode];
    const srcPrim = src.json.meshes[srcNode.mesh].primitives[0];
    const node = json.nodes[col.meshNode];
    const mesh = json.meshes[node.mesh];
    const prim = mesh.primitives[0];
    const ownTimes = (key) => { const ch = col.channels.find((c) => c.key === key); return ch && values(glb, json.animations[ch.a].samplers[ch.c.sampler].input); };
    const keepTiming = rig.ownTiming && rc.channels.every(({ key }) => [rig.tracks.get(key).count, rig.tracks.get(key).times.length].includes(ownTimes(key)?.length));
    const before = PHASES.map((ph) => points(glb, col, ph));
    const own = values(glb, prim.attributes.POSITION);
    const ref = values(src, srcPrim.attributes.POSITION);
    const refNormal = values(src, srcPrim.attributes.NORMAL);
    const joint = values(shape.glb, shapePrim.attributes.JOINTS_0);
    const srcIbm = values(src, src.json.skins[srcNode.skin].inverseBindMatrices);
    const ibm = new Float32Array(srcIbm.length);
    const normal = new Float32Array(refNormal.length);
    let uniform = true;
    for (let k = 0; k < srcIbm.length / 16; k++) {
      const idx = [];
      for (let v = 0; v < joint.length / 4; v++) if (joint[v * 4] === k) idx.push(v);
      const m = affine(ref, own, idx);
      ibm.set(multiplyMatrix(Array.from(srcIbm.subarray(k * 16, k * 16 + 16)), invert(m)), k * 16);
      const sc = Math.cbrt(m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]));
      [0, 1, 2, 4, 5, 6, 8, 9, 10].forEach((i) => { if (Math.abs(m[i] / sc - IDENTITY_MATRIX[i]) > 1e-4) uniform = false; });
      for (const v of idx) {
        const n = [0, 1, 2].map((i) => m[i] * refNormal[v * 3] + m[4 + i] * refNormal[v * 3 + 1] + m[8 + i] * refNormal[v * 3 + 2]);
        const l = Math.hypot(...n) || 1;
        normal.set(n.map((x) => x / l), v * 3);
      }
    }

    for (const k of Object.keys(shapePrim.attributes)) {
      if (k === 'POSITION' || (k === 'COLOR_0' && prim.attributes.COLOR_0 !== undefined)) continue;
      prim.attributes[k] = k === 'NORMAL' ? (uniform ? copyAccessor(src, srcPrim.attributes.NORMAL, json, parts, size) : addAccessor(json, parts, size, normal, 'VEC3')) : copyAccessor(shape.glb, shapePrim.attributes[k], json, parts, size);
    }
    if (src.json.meshes[srcNode.mesh].weights) mesh.weights = [...src.json.meshes[srcNode.mesh].weights];
    json.skins[node.skin].inverseBindMatrices = addAccessor(json, parts, size, ibm, 'MAT4');
    const srcByPuff = new Map([...rc.puff].map(([j, p]) => [p, src.json.nodes[j]]));
    for (const [j, p] of col.puff) {
      const s = srcByPuff.get(p);
      for (const k of ['translation', 'rotation', 'scale']) { if (s[k]) json.nodes[j][k] = [...s[k]]; else delete json.nodes[j][k]; }
    }
    for (const ch of col.channels) {
      const tr = rig.tracks.get(ch.key);
      const t = keepTiming ? ownTimes(ch.key) : tr.times;
      const times = t.length === tr.count ? Float64Array.from(tr.keep, (i) => t[i]) : t;
      const anim = json.animations[ch.a];
      const type = ch.key === 'weights' ? 'SCALAR' : ch.c.target.path === 'rotation' ? 'VEC4' : 'VEC3';
      const input = addValues(json, parts, size, { componentType: 5126, type: 'SCALAR' }, times);
      json.accessors[input].min = [Math.fround(times[0])]; json.accessors[input].max = [Math.fround(times[times.length - 1])];
      anim.samplers.push({ input, output: addValues(json, parts, size, { componentType: 5126, type }, tr.data), interpolation: tr.interpolation });
      ch.c.sampler = anim.samplers.length - 1;
    }

    const bin = Buffer.concat(parts);
    parts.length = 0; parts.push(bin);
    const now = { json, bin };
    const g = json.nodes[col.group];
    const canonical = PHASES.map((ph) => points(now, col, ph, IDENTITY_MATRIX));
    const all = (arr) => { const out = new Float64Array(arr.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of arr) { out.set(a, o); o += a.length; } return out; };
    const p = fit(all(canonical), all(before));
    delete g.matrix;
    g.translation = p.translation;
    g.rotation = [0, Math.sin(p.yaw / 2), 0, Math.cos(p.yaw / 2)];
    g.scale = [p.scale, p.scale, p.scale];
    if (Math.abs(p.yaw) < 1e-6) delete g.rotation;
    if (welds && prim.indices === undefined) { weld(now, prim, welds, parts, size); now.bin = Buffer.concat(parts); parts.length = 0; parts.push(now.bin); }
    const after = PHASES.map((ph) => points(now, col, ph));
    let err = 0;
    after.forEach((a, i) => { for (let k = 0; k < a.length; k++) err = Math.max(err, Math.abs(a[k] - before[i][k])); });
    report.push(`${col.name} ${rig.file === relative(WORK, file) ? 'rig' : `off ${(100 * err / spread(before[1])).toFixed(2)}%`} timing ${keepTiming ? 'own' : 'rig'}`);
  }
  const out = prune(json, parts[0]);
  console.log(`${relative(WORK, file)}: ${report.join(', ')}`);
  if (!dry) writeGlb(file, out.json, out.bin, writeFileSync);
}
