import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const WORKFILES = resolve(ROOT, 'kits/workfiles') + sep;
export const ANIMS = resolve(ROOT, 'kits/anims');
const ANIM_INDEX = resolve(ANIMS, 'index.json');

export function parseGlb(buf, path) {
  if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) {
    throw new Error(`not a valid GLB: ${path}`);
  }
  if (buf.readUInt32LE(16) !== 0x4e4f534a) throw new Error(`first chunk is not JSON: ${path}`);

  const jsonLength = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLength).toString('utf8'));

  let bin = null;
  let offset = 20 + jsonLength;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32LE(offset);
    const type = buf.readUInt32LE(offset + 4);
    if (type === 0x004e4942) bin = buf.subarray(offset + 8, offset + 8 + length);
    offset += 8 + length;
  }

  const glb = path && json.buffers?.some((b) => b.uri) ? inlineBuffers(json, bin, path) : { json, bin };
  return json.extensionsUsed?.includes(QUANTIZED) ? dequantize(glb) : glb;
}

const QUANTIZED = 'KHR_mesh_quantization';
const NORMALIZED = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

function vertexAccessors(json) {
  const kinds = new Map();
  const other = new Set();
  for (const mesh of json.meshes ?? []) {
    for (const p of mesh.primitives ?? []) {
      for (const [name, i] of Object.entries(p.attributes ?? {})) {
        const kind = name === 'NORMAL' ? 'normal' : name.startsWith('TEXCOORD_') ? 'uv' : null;
        if (!kind || (kinds.has(i) && kinds.get(i) !== kind)) other.add(i);
        else kinds.set(i, kind);
      }
      if (p.indices !== undefined) other.add(p.indices);
      for (const t of p.targets ?? []) Object.values(t).forEach((i) => other.add(i));
    }
  }
  for (const a of json.animations ?? []) for (const s of a.samplers) other.add(s.input).add(s.output);
  for (const s of json.skins ?? []) other.add(s.inverseBindMatrices);
  for (const i of other) kinds.delete(i);
  return kinds;
}

function repack(json, bin, convert) {
  const parts = [];
  let size = 0;
  const push = (bytes) => {
    const pad = (4 - (size % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); size += pad; }
    parts.push(bytes);
    size += bytes.length;
    return size - bytes.length;
  };
  const kept = (json.accessors ?? []).filter((_, i) => !convert.has(i));
  const used = new Set([
    ...kept.flatMap((a) => [a.bufferView, a.sparse?.indices.bufferView, a.sparse?.values.bufferView]),
    ...(json.images ?? []).map((im) => im.bufferView),
  ]);
  const bufferViews = [];
  const moved = new Map();
  (json.bufferViews ?? []).forEach((v, i) => {
    if (!used.has(i)) return;
    moved.set(i, bufferViews.length);
    const start = v.byteOffset ?? 0;
    bufferViews.push({ ...v, buffer: 0, byteOffset: push(bin.subarray(start, start + v.byteLength)) });
  });
  const accessors = (json.accessors ?? []).map((a, i) => {
    const c = convert.get(i);
    if (!c) {
      const out = a.bufferView === undefined ? { ...a } : { ...a, bufferView: moved.get(a.bufferView) };
      if (a.sparse) {
        out.sparse = {
          ...a.sparse,
          indices: { ...a.sparse.indices, bufferView: moved.get(a.sparse.indices.bufferView) },
          values: { ...a.sparse.values, bufferView: moved.get(a.sparse.values.bufferView) },
        };
      }
      return out;
    }
    bufferViews.push({ buffer: 0, byteOffset: push(c.bytes), byteLength: c.bytes.length, ...(c.byteStride && { byteStride: c.byteStride }), target: 34962 });
    const { min, max, byteOffset, normalized, ...rest } = a;
    return { ...rest, ...c.accessor, bufferView: bufferViews.length - 1 };
  });
  const images = json.images?.map((im) => (im.bufferView === undefined ? im : { ...im, bufferView: moved.get(im.bufferView) }));
  return {
    json: { ...json, accessors, bufferViews, ...(images && { images }), buffers: [{ byteLength: size }] },
    bin: Buffer.concat(parts),
  };
}

function setQuantized(json, on) {
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    const list = (json[key] ?? []).filter((e) => e !== QUANTIZED);
    if (on) list.push(QUANTIZED);
    if (list.length) json[key] = list;
    else delete json[key];
  }
  return json;
}

const singleBuffer = (json) => json.buffers?.length === 1 && !json.buffers[0].uri;

function dequantize(glb) {
  if (!singleBuffer(glb.json)) return glb;
  const convert = new Map();
  for (const [i] of vertexAccessors(glb.json)) {
    const a = glb.json.accessors[i];
    const scale = NORMALIZED[a.componentType];
    if (!a.normalized || !scale || a.sparse) continue;
    const data = Float32Array.from(readAccessor(glb, i).data, (v) => Math.max(v / scale, -1));
    convert.set(i, { bytes: Buffer.from(data.buffer), accessor: { componentType: 5126 } });
  }
  if (!convert.size) return glb;
  const out = repack(glb.json, glb.bin, convert);
  const still = (out.json.meshes ?? []).some((m) => m.primitives.some((p) =>
    Object.entries(p.attributes).some(([name, i]) => /^(POSITION|NORMAL|TANGENT|TEXCOORD_)/.test(name) && out.json.accessors[i].componentType !== 5126)));
  if (!still) setQuantized(out.json, false);
  return out;
}

function quantizeNormal(x, y, z) {
  const l = Math.hypot(x, y, z);
  const k = l > 1e-9 && Math.abs(l * l - 1) > UNIT_TOLERANCE / 2 ? 32767 / l : 32767;
  return [x, y, z].map((v) => Math.max(-32767, Math.min(32767, Math.round(v * k))));
}

function quantize(json, bin) {
  if (!singleBuffer(json)) return { json, bin };
  const convert = new Map();
  for (const [i, kind] of vertexAccessors(json)) {
    const a = json.accessors[i];
    if (a.componentType !== 5126 || a.sparse || a.bufferView === undefined) continue;
    const { data } = readAccessor({ json, bin }, i);
    if (kind === 'normal') {
      const out = new Int16Array(a.count * 4);
      for (let v = 0; v < a.count; v++) out.set(quantizeNormal(data[v * 3], data[v * 3 + 1], data[v * 3 + 2]), v * 4);
      convert.set(i, { bytes: Buffer.from(out.buffer), byteStride: 8, accessor: { componentType: 5122, normalized: true } });
    } else {
      if (data.some((v) => v < 0 || v > 1)) continue;
      const out = Uint16Array.from(data, (v) => Math.round(v * 65535));
      convert.set(i, { bytes: Buffer.from(out.buffer), accessor: { componentType: 5123, normalized: true } });
    }
  }
  if (!convert.size) return { json, bin };
  const out = repack(json, bin, convert);
  setQuantized(out.json, true);
  return out;
}

function inlineBuffers(json, bin, path) {
  const parts = [bin ?? Buffer.alloc(0)];
  let size = parts[0].length;
  const start = json.buffers.map((b, i) => {
    if (i === 0 && !b.uri) return 0;
    const pad = (4 - (size % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); size += pad; }
    const data = readFileSync(resolve(dirname(path), decodeURIComponent(b.uri)));
    parts.push(data);
    size += data.length;
    return size - data.length;
  });
  for (const view of json.bufferViews ?? []) {
    view.byteOffset = (view.byteOffset ?? 0) + start[view.buffer];
    view.buffer = 0;
  }
  json.buffers = [{ byteLength: size }];
  return { json, bin: Buffer.concat(parts) };
}

export function readGlb(path) {
  return parseGlb(readFileSync(path), path);
}

let animIndex;
function sharedViews() {
  if (animIndex === undefined) {
    animIndex = new Map();
    if (existsSync(ANIM_INDEX)) {
      for (const [file, views] of Object.entries(JSON.parse(readFileSync(ANIM_INDEX, 'utf8')))) {
        for (const [hash, byteOffset, byteLength] of views) {
          if (!animIndex.has(hash)) animIndex.set(hash, []);
          animIndex.get(hash).push({ file, byteOffset, byteLength });
        }
      }
    }
  }
  return animIndex;
}

export const viewHash = (bytes) => createHash('sha1').update(bytes).digest('hex');

export function shareableViews(json) {
  const accessors = new Set();
  for (const a of json.animations ?? []) for (const s of a.samplers) accessors.add(s.input).add(s.output);
  if (!accessors.size) return new Set();
  for (const n of json.nodes ?? []) {
    if (n.skin === undefined || n.mesh === undefined) continue;
    for (const p of json.meshes[n.mesh].primitives) {
      [...Object.values(p.attributes), p.indices, ...(p.targets ?? []).flatMap((t) => Object.values(t))].forEach((i) => i !== undefined && accessors.add(i));
    }
  }
  for (const s of json.skins ?? []) if (s.inverseBindMatrices !== undefined) accessors.add(s.inverseBindMatrices);
  return new Set([...accessors].flatMap((i) => {
    const a = json.accessors[i];
    return [a.bufferView, a.sparse?.indices.bufferView, a.sparse?.values.bufferView];
  }).filter((v) => v !== undefined));
}

export function shareableBytes(json, bin) {
  ({ json, bin } = quantize(json, bin));
  return [...shareableViews(json)].map((vi) => {
    const v = json.bufferViews[vi];
    return bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  });
}

function shareData(path, json, bin) {
  if (!resolve(path).startsWith(WORKFILES) || !json.animations?.length || json.buffers?.length !== 1) return null;
  const index = sharedViews();
  if (!index.size) return null;
  const all = shareableViews(json);
  const hits = new Map();
  const bytesOf = (v) => bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
  for (const vi of all) {
    const view = json.bufferViews[vi];
    for (const at of index.get(viewHash(bytesOf(view))) ?? []) {
      if (at.byteLength !== view.byteLength) continue;
      if (!hits.has(at.file)) hits.set(at.file, { bytes: 0, views: new Map() });
      const hit = hits.get(at.file);
      hit.bytes += view.byteLength;
      hit.views.set(vi, at.byteOffset);
    }
  }
  if (!hits.size) return null;
  const [file, { views }] = [...hits].sort((a, b) => b[1].bytes - a[1].bytes)[0];
  const parts = [];
  let size = 0;
  const bufferViews = json.bufferViews.map((view, vi) => {
    if (views.has(vi)) return { ...view, buffer: 1, byteOffset: views.get(vi) };
    const pad = (4 - (size % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); size += pad; }
    parts.push(bytesOf(view));
    size += view.byteLength;
    return { ...view, buffer: 0, byteOffset: size - view.byteLength };
  });
  if (!size) { parts.push(Buffer.alloc(4)); size = 4; }
  const shared = resolve(ANIMS, file);
  const uri = relative(dirname(resolve(path)), shared).split(sep).join('/');
  const byteLength = readFileSync(shared).length;
  return { json: { ...json, bufferViews, buffers: [{ byteLength: size }, { uri, byteLength }] }, bin: Buffer.concat(parts) };
}

export function copyGlb(src, dst, bytes) {
  const glb = parseGlb(bytes ?? readFileSync(src), src);
  writeGlb(dst, glb.json, glb.bin, writeFileSync);
}

function boundTargets(json, bin) {
  const missing = new Set((json.meshes ?? []).flatMap((m) => m.primitives).flatMap((p) => p.targets ?? [])
    .map((t) => t.POSITION).filter((i) => i !== undefined && !json.accessors[i].min && !json.accessors[i].sparse));
  if (!missing.size) return json;
  const accessors = json.accessors.map((a, i) => {
    if (!missing.has(i)) return a;
    const { data } = a.bufferView === undefined ? { data: [0, 0, 0] } : readAccessor({ json, bin }, i);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    data.forEach((v, k) => { min[k % 3] = Math.min(min[k % 3], v); max[k % 3] = Math.max(max[k % 3], v); });
    return { ...a, min, max };
  });
  return { ...json, accessors };
}

export function writeGlb(path, json, bin, writeFile) {
  ({ json, bin } = quantize(json, bin));
  json = boundTargets(json, bin);
  const shared = shareData(path, json, bin);
  if (shared) ({ json, bin } = shared);
  const padding = (n) => (4 - (n % 4)) % 4;
  const jsonBuf = Buffer.from(JSON.stringify(json), 'utf8');
  const jsonChunk = Buffer.concat([jsonBuf, Buffer.alloc(padding(jsonBuf.length), 0x20)]);
  const binChunk = Buffer.concat([bin, Buffer.alloc(padding(bin.length), 0)]);

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonChunk.length + 8 + binChunk.length, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonChunk.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binChunk.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);

  writeFile(path, Buffer.concat([header, jsonHeader, jsonChunk, binHeader, binChunk]));
}

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(...a);
export const norm = (a) => { const l = len(a) || 1; return a.map((x) => x / l); };

export const IDENTITY_MATRIX = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export function multiplyMatrix(a, b) {
  const r = new Array(16).fill(0);
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[column * 4 + k];
      r[column * 4 + row] = sum;
    }
  }
  return r;
}

export function nodeMatrix(node) {
  if (node.matrix) return node.matrix;

  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
  const xx = qx * x2, xy = qx * y2, xz = qx * z2;
  const yy = qy * y2, yz = qy * z2, zz = qz * z2;
  const wx = qw * x2, wy = qw * y2, wz = qw * z2;

  return [
    (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
    (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
    (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

const multiplyPoint = (m, x, y, z) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];

export const toSrgb = (linear) => {
  const v = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(Math.max(v, 0), 1) * 255);
};

const COMPONENT = {
  5120: Int8Array, 5121: Uint8Array, 5122: Int16Array,
  5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array,
};
const PARTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readAccessor({ json, bin }, index) {
  const accessor = json.accessors[index];
  if (accessor.sparse) throw new Error('sparse accessor is not supported');

  const Type = COMPONENT[accessor.componentType];
  const width = PARTS[accessor.type];
  const bufferView = json.bufferViews[accessor.bufferView];
  const start = (bufferView.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const step = bufferView.byteStride ?? width * Type.BYTES_PER_ELEMENT;

  const out = new Float64Array(accessor.count * width);
  for (let i = 0; i < accessor.count; i++) {
    const row = new Type(bin.buffer, bin.byteOffset + start + i * step, width);
    for (let k = 0; k < width; k++) out[i * width + k] = row[k];
  }
  return { data: out, width, count: accessor.count };
}

// The UV-carrying primitives of a model, in file order, each with the vertex groups
// its index buffer ties together. A shell is one such group: flat shading splits
// vertices along every hard edge, so a part is many shells, not one. The lowest
// member vertex names a shell, so the numbering follows the file rather than the
// order the groups happened to close in, and stays the same between tools.
export function meshShells(glb) {
  const { json } = glb;
  const out = [];
  const seen = new Set();
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const uv = prim.attributes?.TEXCOORD_0;
      if (uv === undefined || seen.has(uv)) continue;
      seen.add(uv);
      const count = json.accessors[uv].count;
      const parent = new Int32Array(count);
      for (let i = 0; i < count; i++) parent[i] = i;
      const find = (i) => {
        while (parent[i] !== i) i = parent[i] = parent[parent[i]];
        return i;
      };
      const union = (a, b) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
      };
      if (prim.indices !== undefined) {
        const idx = readAccessor(glb, prim.indices);
        for (let t = 0; t + 2 < idx.count; t += 3) {
          union(idx.data[t], idx.data[t + 1]);
          union(idx.data[t + 1], idx.data[t + 2]);
        }
      }
      const groups = new Map();
      for (let i = 0; i < count; i++) {
        const root = find(i);
        if (!groups.has(root)) groups.set(root, []);
        groups.get(root).push(i);
      }
      const members = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([, m]) => m);
      out.push({ mesh: mesh.name ?? '', prim, uv, count, members });
    }
  }
  return out;
}

// The parts of a model, for a file that names none. Flat shading splits a vertex along
// every hard edge, so shells of one object still share exact positions while two objects
// that only intersect in space share none: welding shells by position separates the
// arrows from the shield they are stuck in. What that leaves is every peg and stud on a
// tile of its own, so the smallest part joins the one it sits nearest -- by the gap
// between their boxes, a part inside another scoring zero -- until `want` are left. A
// part never crosses a primitive: merging across one would make it draw in two
// materials, so a model with more primitives than `want` keeps one part each.
export function meshParts(glb, want = 8) {
  const parts = [];
  for (const group of meshShells(glb)) {
    const pos = readAccessor(glb, group.prim.attributes.POSITION);
    const idx = readAccessor(glb, group.prim.indices);
    const key = (i) => [0, 1, 2].map((k) => Math.round(pos.data[i * 3 + k] * 1e4)).join(',');
    const parent = group.members.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const owner = new Map();
    group.members.forEach((members, s) => {
      for (const v of members) {
        const k = key(v);
        if (owner.has(k)) {
          const a = find(owner.get(k)); const b = find(s);
          if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
        } else owner.set(k, s);
      }
    });
    const of = new Map();
    group.members.forEach((members, s) => { for (const v of members) of.set(v, find(s)); });
    const byRoot = new Map();
    for (let t = 0; t + 2 < idx.count; t += 3) {
      const root = of.get(idx.data[t]);
      if (!byRoot.has(root)) byRoot.set(root, []);
      byRoot.get(root).push(idx.data[t], idx.data[t + 1], idx.data[t + 2]);
    }
    for (const [, indices] of byRoot) parts.push({ prim: group.prim, pos, indices });
  }

  const measure = (p) => {
    const lo = [Infinity, Infinity, Infinity]; const hi = [-Infinity, -Infinity, -Infinity];
    for (const v of new Set(p.indices)) for (let k = 0; k < 3; k++) {
      const c = p.pos.data[v * 3 + k];
      if (c < lo[k]) lo[k] = c;
      if (c > hi[k]) hi[k] = c;
    }
    p.lo = lo; p.hi = hi;
    p.span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  };
  parts.forEach(measure);

  const gap = (a, b) => {
    let d = 0;
    for (let k = 0; k < 3; k++) {
      const over = Math.max(a.lo[k] - b.hi[k], b.lo[k] - a.hi[k], 0);
      d += over * over;
    }
    return Math.sqrt(d);
  };

  let left = parts;
  while (left.length > want) {
    left.sort((a, b) => a.span - b.span);
    // the smallest part of a primitive that holds only it has nowhere to go; the next
    // smallest still might, so pass over it rather than stopping the whole merge
    const small = left.find((p) => left.some((q) => q !== p && q.prim === p.prim));
    if (!small) break;
    const hosts = left.filter((p) => p !== small && p.prim === small.prim);
    const host = hosts.reduce((best, p) => {
      const d = gap(small, p); const bd = gap(small, best);
      if (d < bd - 1e-6) return p;
      return d < bd + 1e-6 && p.span > best.span ? p : best;
    }, hosts[0]);
    host.indices.push(...small.indices);
    measure(host);
    left = left.filter((p) => p !== small);
  }
  return left.sort((a, b) => b.indices.length - a.indices.length);
}

const STRICT_ANGLES = [0, 30, 45, 60, 90];
const STRICT_TOLERANCE = 2;

function isStrictAngle(component) {
  const degrees = Math.acos(Math.min(1, Math.abs(component))) * (180 / Math.PI);
  return STRICT_ANGLES.some((a) => Math.abs(degrees - a) < STRICT_TOLERANCE);
}

export function measureScene(glb) {
  const { json } = glb;
  const nodes = json.nodes ?? [];
  const world = worldMatrices(json);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const grab = (p) => {
    for (let axis = 0; axis < 3; axis++) {
      if (p[axis] < min[axis]) min[axis] = p[axis];
      if (p[axis] > max[axis]) max[axis] = p[axis];
    }
  };

  let triangles = 0;
  let calls = 0;
  let vertices = 0;
  let surfaceArea = 0;
  let minEdgeSq = Infinity;
  let strictArea = 0;

  const processTriangle = (a, b, c) => {
    const abx = a[0] - b[0], aby = a[1] - b[1], abz = a[2] - b[2];
    const cbx = c[0] - b[0], cby = c[1] - b[1], cbz = c[2] - b[2];
    const cax = c[0] - a[0], cay = c[1] - a[1], caz = c[2] - a[2];

    const lenAb = abx * abx + aby * aby + abz * abz;
    const lenCb = cbx * cbx + cby * cby + cbz * cbz;
    const lenCa = cax * cax + cay * cay + caz * caz;
    if (lenAb > 0 && lenAb < minEdgeSq) minEdgeSq = lenAb;
    if (lenCb > 0 && lenCb < minEdgeSq) minEdgeSq = lenCb;
    if (lenCa > 0 && lenCa < minEdgeSq) minEdgeSq = lenCa;

    const nx = cby * abz - cbz * aby;
    const ny = cbz * abx - cbx * abz;
    const nz = cbx * aby - cby * abx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    const area = len / 2;
    surfaceArea += area;
    if (area > 0 && isStrictAngle(nx / len) && isStrictAngle(ny / len) && isStrictAngle(nz / len)) {
      strictArea += area;
    }
  };

  nodes.forEach((node, index) => {
    if (node.mesh === undefined || !world[index]) return;

    const counted = new Set();
    for (const prim of json.meshes[node.mesh].primitives ?? []) {
      calls++;

      const count = prim.indices !== undefined
        ? json.accessors[prim.indices]
        : json.accessors[prim.attributes.POSITION];
      const isTriangles = (prim.mode ?? 4) === 4;
      if (isTriangles) triangles += Math.floor((count?.count ?? 0) / 3);

      const position = readAccessor(glb, prim.attributes.POSITION);
      if (!counted.has(prim.attributes.POSITION)) vertices += position.count;
      counted.add(prim.attributes.POSITION);
      const skin = node.skin !== undefined && prim.attributes.JOINTS_0 !== undefined
        ? json.skins[node.skin]
        : null;

      const world_ = new Array(position.count);
      if (!skin) {
        for (let v = 0; v < position.count; v++) {
          const p = multiplyPoint(world[index], position.data[v * 3], position.data[v * 3 + 1], position.data[v * 3 + 2]);
          world_[v] = p;
          grab(p);
        }
      } else {
        const bind = readAccessor(glb, skin.inverseBindMatrices);
        const joints = readAccessor(glb, prim.attributes.JOINTS_0);
        const weightsData = readAccessor(glb, prim.attributes.WEIGHTS_0);
        const skinMatrix = skin.joints.map((node, k) =>
          multiplyMatrix(world[node] ?? IDENTITY_MATRIX, Array.from(bind.data.slice(k * 16, k * 16 + 16))),
        );

        for (let v = 0; v < position.count; v++) {
          const [x, y, z] = [position.data[v * 3], position.data[v * 3 + 1], position.data[v * 3 + 2]];
          const out = [0, 0, 0];
          let sum = 0;
          for (let k = 0; k < 4; k++) {
            const weight = weightsData.data[v * 4 + k];
            if (!weight) continue;
            const m = skinMatrix[joints.data[v * 4 + k]];
            if (!m) continue;
            sum += weight;
            const p = multiplyPoint(m, x, y, z);
            for (let axis = 0; axis < 3; axis++) out[axis] += weight * p[axis];
          }
          const p = sum === 0 ? multiplyPoint(world[index], x, y, z) : out.map((v) => v / sum);
          world_[v] = p;
          grab(p);
        }
      }

      if (!isTriangles) continue;
      const indices = prim.indices !== undefined ? readAccessor(glb, prim.indices) : null;
      const at = (i) => world_[indices ? indices.data[i] : i];
      for (let i = 0; i + 2 < (indices ? indices.count : position.count); i += 3) {
        processTriangle(at(i), at(i + 1), at(i + 2));
      }
    }
  });

  const round = (v) => Math.round(v * 1000) / 1000;
  const measure = (axis) => (min[axis] === Infinity ? 0 : round(max[axis] - min[axis]));
  const size = [measure(0), measure(1), measure(2)];
  const exact = (axis) => (min[axis] === Infinity ? 0 : max[axis] - min[axis]);

  return {
    wdh: [size[0], size[2], size[1]],
    wdhExact: [exact(0), exact(2), exact(1)],
    min: min.map((v) => (Number.isFinite(v) ? round(v) : 0)),
    max: max.map((v) => (Number.isFinite(v) ? round(v) : 0)),
    triangles,
    calls,
    vertices,
    isGridModular: [size[0], size[2]].every((v) => v > 0 && (v % 0.25 < 0.02 || v % 0.25 > 0.23)),
    isGrounded: Number.isFinite(min[1]) && Math.abs(min[1]) < 0.02,
    pivotIsCenter: Number.isFinite(min[0]) && Math.abs((min[0] + max[0]) / 2) < 0.02 && Math.abs((min[2] + max[2]) / 2) < 0.02,
    minEdgeLength: minEdgeSq === Infinity ? 0 : round(Math.sqrt(minEdgeSq)),
    averageTriangleArea: triangles > 0 ? surfaceArea / triangles : 0,
    strictAnglePercent: surfaceArea > 0 ? (strictArea / surfaceArea) * 100 : 0,
  };
}

const SMOOTH_COS = Math.cos((2 * Math.PI) / 180);
const UNIT_TOLERANCE = 0.00674;

// Share of the surface, by area, on triangles with a vertex normal more than 2° off the face.
export function smoothShare(glb) {
  let area = 0;
  let smooth = 0;
  for (const mesh of glb.json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if ((prim.mode ?? 4) !== 4 || prim.attributes.POSITION === undefined) continue;
      const pos = readAccessor(glb, prim.attributes.POSITION).data;
      const nrm = prim.attributes.NORMAL !== undefined ? readAccessor(glb, prim.attributes.NORMAL).data : null;
      const idx = prim.indices !== undefined ? readAccessor(glb, prim.indices).data : null;
      const count = idx ? idx.length : pos.length / 3;
      for (let t = 0; t + 2 < count; t += 3) {
        const c = [0, 1, 2].map((k) => (idx ? idx[t + k] : t + k));
        const u = [0, 1, 2].map((k) => pos[c[1] * 3 + k] - pos[c[0] * 3 + k]);
        const v = [0, 1, 2].map((k) => pos[c[2] * 3 + k] - pos[c[0] * 3 + k]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const len = Math.hypot(...n);
        if (!len) continue;
        area += len / 2;
        if (!nrm) continue;
        const bent = c.some((i) => {
          const m = [nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]];
          return Math.abs(m[0] * n[0] + m[1] * n[1] + m[2] * n[2]) / (len * (Math.hypot(...m) || 1)) < SMOOTH_COS;
        });
        if (bent) smooth += len / 2;
      }
    }
  }
  return area ? smooth / area : 0;
}

// Vertex normals the glTF validator rejects as not unit length, zero-length ones included.
export function badNormals(glb) {
  let bad = 0;
  for (const mesh of glb.json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      if (prim.attributes.NORMAL === undefined) continue;
      const nrm = readAccessor(glb, prim.attributes.NORMAL).data;
      for (let i = 0; i < nrm.length; i += 3) {
        if (Math.abs(nrm[i] ** 2 + nrm[i + 1] ** 2 + nrm[i + 2] ** 2 - 1) > UNIT_TOLERANCE) bad++;
      }
    }
  }
  return bad;
}

export function trianglesPerUnit(triangles, wdh) {
  if (wdh.some((size) => size === 0)) return null;
  const cells = Math.max(0.49, wdh[0] * wdh[1]) * Math.max(0.7, wdh[2]);
  return Math.round(triangles / cells);
}

export function worldMatrices(json) {
  const nodes = json.nodes ?? [];
  const world = new Array(nodes.length).fill(null);
  const setWorld = (index, parent) => {
    if (world[index] || !nodes[index]) return;
    world[index] = multiplyMatrix(parent, nodeMatrix(nodes[index]));
    for (const child of nodes[index].children ?? []) setWorld(child, world[index]);
  };
  for (const index of json.scenes?.[json.scene ?? 0]?.nodes ?? []) setWorld(index, IDENTITY_MATRIX);
  return world;
}

function symmetricEigen(c) {
  const a = c.map((r) => r.slice());
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 50; it++) {
    let p = 0, q = 1, m = Math.abs(a[0][1]);
    if (Math.abs(a[0][2]) > m) { p = 0; q = 2; m = Math.abs(a[0][2]); }
    if (Math.abs(a[1][2]) > m) { p = 1; q = 2; m = Math.abs(a[1][2]); }
    if (m < 1e-18) break;
    const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const cs = Math.cos(th), sn = Math.sin(th);
    for (let k = 0; k < 3; k++) { const x = a[k][p], y = a[k][q]; a[k][p] = cs * x - sn * y; a[k][q] = sn * x + cs * y; }
    for (let k = 0; k < 3; k++) { const x = a[p][k], y = a[q][k]; a[p][k] = cs * x - sn * y; a[q][k] = sn * x + cs * y; }
    for (let k = 0; k < 3; k++) { const x = v[k][p], y = v[k][q]; v[k][p] = cs * x - sn * y; v[k][q] = sn * x + cs * y; }
  }
  return [0, 1, 2].map((i) => ({ value: a[i][i], vector: [v[0][i], v[1][i], v[2][i]] })).sort((x, y) => y.value - x.value);
}

export const TUBE_SLICES = 8;

function primitiveGroups(glb) {
  const { json } = glb;
  const groups = meshShells(glb).map((g) => ({ ...g, numbered: true }));
  const seen = new Set(groups.map((g) => g.prim.attributes.POSITION));
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      const position = prim.attributes?.POSITION;
      if (position === undefined || seen.has(position) || (prim.mode ?? 4) !== 4) continue;
      seen.add(position);
      const count = json.accessors[position].count;
      const parent = new Int32Array(count);
      for (let i = 0; i < count; i++) parent[i] = i;
      const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
      const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb); };
      const idx = prim.indices !== undefined ? readAccessor(glb, prim.indices).data : Array.from({ length: count }, (_, i) => i);
      for (let t = 0; t + 2 < idx.length; t += 3) { union(idx[t], idx[t + 1]); union(idx[t + 1], idx[t + 2]); }
      const byRoot = new Map();
      for (let i = 0; i < count; i++) {
        const r = find(i);
        if (!byRoot.has(r)) byRoot.set(r, []);
        byRoot.get(r).push(i);
      }
      groups.push({ prim, members: [...byRoot.values()], numbered: false });
    }
  }
  return groups;
}

function weldedParts(glb) {
  const { json } = glb;
  const world = worldMatrices(json);
  const linearOf = new Map();
  (json.nodes ?? []).forEach((node, i) => {
    if (node.mesh === undefined || linearOf.has(node.mesh) || !world[i]) return;
    const m = world[i];
    linearOf.set(node.mesh, node.skin === undefined ? [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]] : [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });
  const meshOf = new Map();
  (json.meshes ?? []).forEach((mesh, i) => { for (const prim of mesh.primitives ?? []) meshOf.set(prim, i); });

  const out = [];
  let shellBase = 0;
  for (const group of primitiveGroups(glb)) {
    const linear = linearOf.get(meshOf.get(group.prim)) ?? [1, 0, 0, 0, 1, 0, 0, 0, 1];
    const apply = (x, y, z) => [
      linear[0] * x + linear[3] * y + linear[6] * z,
      linear[1] * x + linear[4] * y + linear[7] * z,
      linear[2] * x + linear[5] * y + linear[8] * z,
    ];
    const pos = readAccessor(glb, group.prim.attributes.POSITION);
    const key = (i) => [0, 1, 2].map((k) => Math.round(pos.data[i * 3 + k] * 1e4)).join(',');
    const parent = group.members.map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const owner = new Map();
    group.members.forEach((members, s) => {
      for (const v of members) {
        const k = key(v);
        if (!owner.has(k)) { owner.set(k, s); continue; }
        const a = find(owner.get(k)), b = find(s);
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
      }
    });
    const parts = new Map();
    group.members.forEach((members, s) => {
      const root = find(s);
      if (!parts.has(root)) parts.set(root, { shells: [], vertices: [], points: new Map() });
      const part = parts.get(root);
      if (group.numbered) part.shells.push(shellBase + s + 1);
      for (const v of members) {
        part.vertices.push(v);
        part.points.set(key(v), apply(pos.data[v * 3], pos.data[v * 3 + 1], pos.data[v * 3 + 2]));
      }
    });
    if (group.numbered) shellBase += group.members.length;

    for (const part of parts.values()) out.push({ prim: group.prim, linear, shells: part.shells, vertices: part.vertices, points: [...part.points.values()] });
  }
  return out;
}

export function measureTubes(glb) {
  const tubes = [];
  for (const part of weldedParts(glb)) {
    const points = part.points;
    if (points.length < 10) continue;
    const center = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
    const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (const p of points) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[i][j] += (p[i] - center[i]) * (p[j] - center[j]);
    const [{ vector: axis }, { vector: u }, { vector: w }] = symmetricEigen(cov);
    const local = points.map((p) => {
      const d = [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
      return [dot(d, axis), dot(d, u), dot(d, w)];
    });
    const tMin = Math.min(...local.map((l) => l[0]));
    const span = Math.max(...local.map((l) => l[0])) - tMin;
    if (!(span > 0)) continue;
    const slices = Array.from({ length: TUBE_SLICES }, () => []);
    for (const l of local) slices[Math.min(TUBE_SLICES - 1, Math.floor((l[0] - tMin) / span * TUBE_SLICES))].push(l);
    const rings = [];
    let round = true;
    for (const slice of slices) {
      if (slice.length < 5) continue;
      const cu = slice.reduce((s, l) => s + l[1], 0) / slice.length;
      const cw = slice.reduce((s, l) => s + l[2], 0) / slice.length;
      const reach = slice.map((l) => Math.hypot(l[1] - cu, l[2] - cw));
      const far = Math.max(...reach);
      const rim = slice.filter((_, i) => reach[i] > 0.35 * far);
      const radii = reach.filter((r) => r > 0.35 * far).sort((a, b) => a - b);
      const directions = new Set(rim.map((l) => Math.round(Math.atan2(l[2] - cw, l[1] - cu) / (Math.PI / 12))));
      if (directions.size < 5 || radii[radii.length - 1] / radii[0] > 2.5) { round = false; break; }
      const t = slice.reduce((s, l) => s + l[0], 0) / slice.length;
      rings.push({ t, cu, cw, radius: radii[Math.floor(radii.length / 2)] });
    }
    if (!round || rings.length < 2) continue;
    const radii = rings.map((r) => r.radius).sort((a, b) => a - b);
    const radius = radii[Math.floor(radii.length / 2)];
    if (!(radius > 0) || span < 5 * radius || radii[radii.length - 1] > 2.5 * radii[0]) continue;
    tubes.push({
      prim: part.prim,
      shells: part.shells,
      vertices: part.vertices,
      diameter: 2 * radius,
      length: span,
      linear: part.linear,
      frame: { center, axis, u, w, rings },
    });
  }
  return tubes;
}

const STICK_RATIO = 6;

function narrowestTurn(points, center, u, w) {
  const uw = points.map((p) => {
    const d = [p[0] - center[0], p[1] - center[1], p[2] - center[2]];
    return [dot(d, u), dot(d, w)];
  });
  let best = 0;
  let bestWidth = Infinity;
  for (let deg = 0; deg < 180; deg++) {
    const r = deg * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
    let lo = Infinity, hi = -Infinity;
    for (const [x, y] of uw) { const t = x * cs + y * sn; if (t < lo) lo = t; if (t > hi) hi = t; }
    if (hi - lo < bestWidth) { bestWidth = hi - lo; best = r; }
  }
  const cs = Math.cos(best), sn = Math.sin(best);
  return [[0, 1, 2].map((k) => u[k] * cs + w[k] * sn), [0, 1, 2].map((k) => -u[k] * sn + w[k] * cs)];
}

function stickShape(points) {
  if (points.length < 6) return null;
  const center = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
  const cov = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of points) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[i][j] += (p[i] - center[i]) * (p[j] - center[j]);
  const [{ vector: axis }, { vector: u0 }, { vector: w0 }] = symmetricEigen(cov);
  const [u, w] = narrowestTurn(points, center, u0, w0);
  const extent = (dir) => {
    let lo = Infinity, hi = -Infinity;
    for (const p of points) { const t = dot([p[0] - center[0], p[1] - center[1], p[2] - center[2]], dir); if (t < lo) lo = t; if (t > hi) hi = t; }
    return hi - lo;
  };
  const length = extent(axis), narrow = extent(u), wide = extent(w);
  if (!(wide > 0) || length < STICK_RATIO * wide) return null;
  return { width: narrow, wide, length, frame: { center, axis, u, w } };
}

export function measureSticks(glb) {
  const sticks = [];
  for (const part of weldedParts(glb)) {
    const shape = stickShape(part.points);
    if (shape) sticks.push({ prim: part.prim, shells: part.shells, vertices: part.vertices, linear: part.linear, ...shape });
  }
  return sticks;
}

const PLANE_TOLERANCE = 0.003;

export function measureStrips(glb) {
  const strips = [];
  const indicesOf = new Map();
  for (const part of weldedParts(glb)) {
    if (part.points.length < 12) continue;
    const prim = part.prim;
    if (!indicesOf.has(prim)) {
      const count = glb.json.accessors[prim.attributes.POSITION].count;
      indicesOf.set(prim, prim.indices !== undefined ? readAccessor(glb, prim.indices).data : Array.from({ length: count }, (_, i) => i));
    }
    const idx = indicesOf.get(prim);
    const pos = readAccessor(glb, prim.attributes.POSITION);
    const l = part.linear;
    const at = (i) => {
      const x = pos.data[i * 3], y = pos.data[i * 3 + 1], z = pos.data[i * 3 + 2];
      return [l[0] * x + l[3] * y + l[6] * z, l[1] * x + l[4] * y + l[7] * z, l[2] * x + l[5] * y + l[8] * z];
    };
    const own = new Set(part.vertices);
    const tris = [];
    for (let t = 0; t + 2 < idx.length; t += 3) {
      if (!own.has(idx[t])) continue;
      const vs = [idx[t], idx[t + 1], idx[t + 2]];
      const p = vs.map(at);
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const len = Math.hypot(...n);
      if (len < 1e-12) continue;
      tris.push({ vs, p, normal: n.map((v) => v / len) });
    }
    const planes = [];
    for (const tri of tris) {
      let plane = planes.find((q) => Math.abs(dot(q.normal, tri.normal)) > 0.9986);
      if (!plane) planes.push(plane = { normal: tri.normal, offsets: [] });
      plane.offsets.push(tri.p.reduce((s, q) => s + dot(plane.normal, q), 0) / 3);
    }
    for (const { normal, offsets } of planes) {
      const levels = [];
      for (const o of offsets.sort((a, b) => a - b)) if (!levels.length || o - levels[levels.length - 1] > PLANE_TOLERANCE) levels.push(o);
      for (let i = 0; i + 1 < levels.length; i++) {
        const lo = levels[i] - PLANE_TOLERANCE, hi = levels[i + 1] + PLANE_TOLERANCE;
        const points = new Map();
        const sides = [[], []];
        const inside = [];
        for (const tri of tris) {
          const o = tri.p.map((q) => dot(normal, q));
          if (!o.every((v) => v >= lo && v <= hi)) continue;
          inside.push(tri);
          tri.vs.forEach((v, k) => points.set(v, tri.p[k]));
          const facing = dot(normal, tri.normal);
          if (Math.abs(facing) > 0.9986) {
            const mean = (o[0] + o[1] + o[2]) / 3;
            if (facing < 0 && Math.abs(mean - levels[i]) <= PLANE_TOLERANCE) sides[0].push(...tri.p);
            if (facing > 0 && Math.abs(mean - levels[i + 1]) <= PLANE_TOLERANCE) sides[1].push(...tri.p);
          }
        }
        if (!sides[0].length || !sides[1].length || points.size >= own.size) continue;
        const shape = stickShape([...points.values()]);
        if (!shape) continue;
        const axis = shape.frame.axis;
        const span = (ps) => { const t = ps.map((q) => dot(q, axis)); return Math.max(...t) - Math.min(...t); };
        if (!sides.every((ps) => span(ps) >= 0.8 * shape.length)) continue;
        const cross = [normal[1] * axis[2] - normal[2] * axis[1], normal[2] * axis[0] - normal[0] * axis[2], normal[0] * axis[1] - normal[1] * axis[0]];
        const across = cross.map((v) => v / (Math.hypot(...cross) || 1));
        const reach = [...points.values()].map((q) => dot(across, q));
        const top = Math.max(...reach), bottom = Math.min(...reach);
        const closed = [[], []];
        for (const tri of inside) {
          const facing = dot(across, tri.normal);
          if (Math.abs(facing) < 0.95) continue;
          const mean = tri.p.reduce((a, q) => a + dot(across, q), 0) / 3;
          if (facing > 0 && top - mean <= PLANE_TOLERANCE) closed[0].push(...tri.p);
          if (facing < 0 && mean - bottom <= PLANE_TOLERANCE) closed[1].push(...tri.p);
        }
        if (closed.some((ps) => ps.length && span(ps) >= 0.8 * shape.length)) strips.push({ prim, vertices: [...points.keys()], linear: part.linear, ...shape });
      }
    }
  }
  return strips;
}

const LAYER_WIDTH = 0.026;
const LAYER_GAP = 0.002;
const LAYER_SHARE = 0.8;
const LAYER_SAMPLES = 24;

function sceneTriangles(glb) {
  const { json } = glb;
  const world = worldMatrices(json);
  const seen = new Set();
  const tris = [];
  (json.nodes ?? []).forEach((node, n) => {
    if (node.mesh === undefined || !world[n]) return;
    for (const prim of json.meshes[node.mesh].primitives ?? []) {
      if (seen.has(prim) || prim.attributes?.POSITION === undefined || (prim.mode ?? 4) !== 4) continue;
      seen.add(prim);
      const m = world[n];
      const pos = readAccessor(glb, prim.attributes.POSITION);
      const idx = prim.indices !== undefined ? readAccessor(glb, prim.indices).data : Array.from({ length: pos.count }, (_, i) => i);
      for (let t = 0; t + 2 < idx.length; t += 3) {
        const vs = [idx[t], idx[t + 1], idx[t + 2]];
        tris.push({ prim, vs, p: vs.map((v) => multiplyPoint(m, pos.data[v * 3], pos.data[v * 3 + 1], pos.data[v * 3 + 2])) });
      }
    }
  });
  return tris;
}

function rayDistance(o, d, [a, b, c]) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = dot(e1, h);
  if (Math.abs(det) < 1e-14) return null;
  const s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const u = dot(s, h) / det;
  if (u < -1e-6 || u > 1 + 1e-6) return null;
  const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
  const v = dot(d, q) / det;
  if (v < -1e-6 || u + v > 1 + 1e-6) return null;
  return dot(e2, q) / det;
}

function liesOnSurface(piece, tris) {
  const u = piece.frame.u.map((x) => x / Math.hypot(...piece.frame.u));
  const own = new Set(piece.vertices);
  const inPiece = (t) => t.prim === piece.prim && t.vs.every((v) => own.has(v));
  const broad = tris.filter((t) => {
    if (!inPiece(t)) return false;
    const e1 = [t.p[1][0] - t.p[0][0], t.p[1][1] - t.p[0][1], t.p[1][2] - t.p[0][2]];
    const e2 = [t.p[2][0] - t.p[0][0], t.p[2][1] - t.p[0][1], t.p[2][2] - t.p[0][2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n);
    return l > 0 && Math.abs(dot(n, u)) / l > 0.9;
  });
  if (!broad.length) return false;
  const others = tris.filter((t) => !inPiece(t));
  const step = Math.max(1, Math.floor(broad.length / LAYER_SAMPLES));
  const samples = broad.filter((_, i) => i % step === 0).map((t) => [0, 1, 2].map((k) => (t.p[0][k] + t.p[1][k] + t.p[2][k]) / 3));
  const reach = piece.width + LAYER_GAP;
  const backed = samples.filter((c) => [u, u.map((x) => -x)].some((d) => others.some((t) => {
    const r = rayDistance(c, d, t.p);
    return r !== null && r > -1e-5 && r < reach;
  }))).length;
  return backed >= LAYER_SHARE * samples.length;
}

export function thinnestPart(glb) {
  const pieces = [
    ...measureTubes(glb).map((t) => ({ ...t, width: t.diameter })),
    ...measureSticks(glb),
    ...measureStrips(glb),
  ].sort((a, b) => a.width - b.width);
  let tris = null;
  for (const piece of pieces) {
    if (piece.width >= LAYER_WIDTH) return piece.width;
    tris ??= sceneTriangles(glb);
    if (!liesOnSurface(piece, tris)) return piece.width;
  }
  return null;
}

const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const WALL_SAMPLES = 400;
const WALL_SHARE = 0.2;
const WALL_MIN_PART = 0.002;
const WALL_FACING = -0.9;

export function wallParts(glb) {
  const key = (q) => q.map((x) => Math.round(x * 1e4)).join(',');
  const tris = [];
  for (const t of sceneTriangles(glb)) {
    const n = cross3(sub3(t.p[1], t.p[0]), sub3(t.p[2], t.p[0]));
    const len = Math.hypot(...n);
    if (len < 1e-12) continue;
    tris.push({ prim: t.prim, p: t.p, n: n.map((x) => x / len), area: len / 2, keys: t.p.map(key) });
  }
  const meshOf = new Map();
  (glb.json.meshes ?? []).forEach((m, i) => (m.primitives ?? []).forEach((q, j) => meshOf.set(q, { mesh: m.name ?? `mesh ${i}`, primitive: j })));
  const parent = tris.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const owner = new Map();
  tris.forEach((t, i) => t.keys.forEach((k) => {
    if (!owner.has(k)) return owner.set(k, i);
    const a = find(owner.get(k)), b = find(i);
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
  }));
  const parts = new Map();
  tris.forEach((t, i) => {
    t.part = find(i);
    if (!parts.has(t.part)) parts.set(t.part, []);
    parts.get(t.part).push(t);
  });
  const total = tris.reduce((s, t) => s + t.area, 0);
  const step = Math.max(1, Math.ceil(tris.length / WALL_SAMPLES));
  const out = [];
  for (const own of parts.values()) {
    const pts = own.flatMap((t) => t.p);
    const where = { ...meshOf.get(own[0].prim), tris: own.length, min: [0, 1, 2].map((k) => Math.min(...pts.map((q) => q[k]))), max: [0, 1, 2].map((k) => Math.max(...pts.map((q) => q[k]))) };
    if (own.reduce((s, t) => s + t.area, 0) < WALL_MIN_PART * total) { out.push({ ...where, wall: null, skipped: 'small' }); continue; }
    const hits = [];
    for (let i = 0; i < own.length; i += Math.min(step, Math.max(1, Math.floor(own.length / 8)))) {
      const t = own[i];
      const o = [0, 1, 2].map((k) => (t.p[0][k] + t.p[1][k] + t.p[2][k]) / 3);
      const d = t.n.map((x) => -x);
      let wall = Infinity;
      for (const b of own) {
        if (b === t || dot(b.n, t.n) > WALL_FACING || b.keys.some((k) => t.keys.includes(k))) continue;
        const r = rayDistance(o, d, b.p);
        if (r !== null && r > 1e-5 && r < wall) wall = r;
      }
      if (wall === Infinity) continue;
      if (wall < LAYER_WIDTH && tris.some((b) => b.part !== t.part && [[t.n, 0], [d, wall]].some(([dir, from]) => {
        const r = rayDistance(o, dir, b.p);
        return r !== null && r > from - 1e-5 && r < from + LAYER_GAP;
      }))) continue;
      hits.push({ wall, area: t.area, at: o });
    }
    if (!hits.length) { out.push({ ...where, wall: null, skipped: 'layer or open' }); continue; }
    hits.sort((a, b) => a.wall - b.wall);
    const sum = hits.reduce((s, h) => s + h.area, 0);
    let acc = 0, wall = hits[hits.length - 1].wall;
    for (const h of hits) { acc += h.area; if (acc >= WALL_SHARE * sum) { wall = h.wall; break; } }
    out.push({ ...where, wall, thinnest: hits[0].wall, at: hits[0].at });
  }
  return out;
}

export function thinnestWall(glb) {
  const walls = wallParts(glb).filter((p) => p.wall !== null).map((p) => p.wall);
  return walls.length ? Math.min(...walls) : null;
}

const THICK_CELLS = 60;
const THICK_PAD = 4;
const THICK_SEAL = 2;
const THICK_VIEWS = [
  ...[-1, 0, 1].flatMap((x) => [0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z]))).filter((d) => d.some(Boolean)),
  ...[[2, 1], [1, 2]].flatMap(([p, q]) => [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [p * sx, 1, q * sz]))),
];

function squaredDistance1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    const fq = f[q] + q * q;
    let p = v[k];
    let s = (fq - f[p] - p * p) / (2 * q - 2 * p);
    while (s <= z[k]) {
      p = v[--k];
      s = (fq - f[p] - p * p) / (2 * q - 2 * p);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const p = v[k];
    d[q] = (q - p) ** 2 + f[p];
  }
}

function squaredDistance(mask, [X, Y, Z]) {
  const f = new Float64Array(mask.length);
  for (let i = 0; i < mask.length; i++) f[i] = mask[i] ? 0 : 1e12;
  const n = Math.max(X, Y, Z);
  const line = new Float64Array(n), out = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  const pass = (length, step, start) => {
    let empty = true;
    for (let k = 0, i = start; k < length; k++, i += step) {
      line[k] = f[i];
      if (line[k] !== 1e12) empty = false;
    }
    if (empty) return;
    squaredDistance1d(line, length, out, v, z);
    for (let k = 0, i = start; k < length; k++, i += step) f[i] = out[k];
  };
  for (let zz = 0; zz < Z; zz++) for (let y = 0; y < Y; y++) pass(X, 1, (zz * Y + y) * X);
  for (let zz = 0; zz < Z; zz++) for (let x = 0; x < X; x++) pass(Y, X, zz * Y * X + x);
  for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) pass(Z, X * Y, y * X + x);
  return f;
}

export function thickness(glb) {
  const { json } = glb;
  const world = worldMatrices(json);
  const triangles = [];
  json.nodes?.forEach((node, n) => {
    if (node.mesh === undefined || !world[n]) return;
    for (const prim of json.meshes[node.mesh].primitives ?? []) {
      if ((prim.mode ?? 4) !== 4 || prim.attributes.POSITION === undefined) continue;
      const pos = readAccessor(glb, prim.attributes.POSITION).data;
      const idx = prim.indices !== undefined ? readAccessor(glb, prim.indices).data : null;
      const count = idx ? idx.length : pos.length / 3;
      for (let t = 0; t + 2 < count; t += 3) {
        triangles.push([0, 1, 2].map((k) => {
          const i = idx ? idx[t + k] : t + k;
          return multiplyPoint(world[n], pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        }));
      }
    }
  });
  if (!triangles.length) return null;

  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const tri of triangles) for (const p of tri) for (let k = 0; k < 3; k++) {
    lo[k] = Math.min(lo[k], p[k]);
    hi[k] = Math.max(hi[k], p[k]);
  }
  const extent = hi.map((h, k) => h - lo[k]);
  const middle = [...extent].sort((a, b) => a - b)[1];
  const cell = Math.max(...extent) / THICK_CELLS;
  if (!(cell > 0) || !(middle > 0)) return null;
  const dims = extent.map((e) => Math.ceil(e / cell) + 2 * THICK_PAD + 1);
  const [X, Y, Z] = dims;
  const at = (x, y, z) => (z * Y + y) * X + x;

  const surface = new Uint8Array(X * Y * Z);
  for (const [a, b, c] of triangles) {
    const u = [0, 1, 2].map((k) => b[k] - a[k]), w = [0, 1, 2].map((k) => c[k] - a[k]);
    const steps = Math.ceil(Math.max(Math.hypot(...u), Math.hypot(...w), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2])) / (cell * 0.4)) + 1;
    const ox = (a[0] - lo[0]) / cell + THICK_PAD, oy = (a[1] - lo[1]) / cell + THICK_PAD, oz = (a[2] - lo[2]) / cell + THICK_PAD;
    const ux = u[0] / steps / cell, uy = u[1] / steps / cell, uz = u[2] / steps / cell;
    const wx = w[0] / steps / cell, wy = w[1] / steps / cell, wz = w[2] / steps / cell;
    for (let i = 0; i <= steps; i++) {
      const rx = ox + ux * i, ry = oy + uy * i, rz = oz + uz * i;
      for (let j = 0; j <= steps - i; j++) {
        surface[(Math.floor(rz + wz * j) * Y + Math.floor(ry + wy * j)) * X + Math.floor(rx + wx * j)] = 1;
      }
    }
  }

  const near = squaredDistance(surface, dims);
  const open = new Uint8Array(surface.length);
  for (let i = 0; i < surface.length; i++) open[i] = near[i] > THICK_SEAL * THICK_SEAL ? 1 : 0;
  const seen = new Uint8Array(surface.length);
  const lit = new Uint8Array(surface.length);
  for (const [dx, dy, dz] of THICK_VIEWS) {
    lit.fill(0);
    const offset = dx + dy * X + dz * X * Y;
    for (let zi = 0; zi < Z; zi++) {
      const z = dz > 0 ? Z - 1 - zi : zi, zEdge = z + dz < 0 || z + dz >= Z;
      for (let yi = 0; yi < Y; yi++) {
        const y = dy > 0 ? Y - 1 - yi : yi, yzEdge = zEdge || y + dy < 0 || y + dy >= Y, row = at(0, y, z);
        for (let xi = 0; xi < X; xi++) {
          const x = dx > 0 ? X - 1 - xi : xi, i = row + x;
          if (!open[i]) continue;
          if (yzEdge || x + dx < 0 || x + dx >= X || lit[i + offset]) lit[i] = seen[i] = 1;
        }
      }
    }
  }
  const reach = squaredDistance(seen, dims);
  const outside = new Uint8Array(surface.length);
  for (let i = 0; i < surface.length; i++) outside[i] = reach[i] <= THICK_SEAL * THICK_SEAL && !surface[i] ? 1 : 0;
  const depth = squaredDistance(outside, dims);
  let sum = 0, solid = 0;
  for (let i = 0; i < surface.length; i++) {
    if (outside[i]) continue;
    sum += Math.sqrt(depth[i]);
    solid++;
  }
  return solid ? (2 * (sum / solid) * cell) / middle : null;
}
