import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const COMP = { 5126: [Float32Array, 4], 5125: [Uint32Array, 4], 5123: [Uint16Array, 2], 5121: [Uint8Array, 1] };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readGlb(file) {
  const b = readFileSync(file);
  const jl = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jl).toString());
  const bin = b.subarray(20 + jl + 8);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const accessor = (i) => {
    const a = json.accessors[i];
    const v = json.bufferViews[a.bufferView];
    const n = SIZE[a.type];
    const [, sz] = COMP[a.componentType];
    const stride = v.byteStride || n * sz;
    const base = (v.byteOffset || 0) + (a.byteOffset || 0);
    const get = { 5126: (o) => dv.getFloat32(o, true), 5125: (o) => dv.getUint32(o, true), 5123: (o) => dv.getUint16(o, true), 5121: (o) => dv.getUint8(o) }[a.componentType];
    const scale = a.normalized ? { 5121: 255, 5123: 65535 }[a.componentType] : 1;
    const out = new Float64Array(a.count * n);
    for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) out[k * n + c] = get(base + k * stride + c * sz) / scale;
    return { data: out, n };
  };
  return { json, accessor };
}

export function meshSoups(glb) {
  const { json, accessor } = glb;
  const soups = [];
  json.nodes.forEach((node, nodeIndex) => {
    if (node.mesh == null) return;
    for (const p of json.meshes[node.mesh].primitives) {
      const at = Object.fromEntries(Object.entries(p.attributes).map(([k, i]) => [k, accessor(i)]));
      const count = at.POSITION.data.length / 3;
      const idx = p.indices != null ? Array.from(accessor(p.indices).data) : Array.from({ length: count }, (_, i) => i);
      const take = (name, n) => {
        if (!at[name]) return null;
        const out = new Float64Array(idx.length * n);
        idx.forEach((v, k) => { for (let c = 0; c < n; c++) out[k * n + c] = at[name].data[v * at[name].n + c]; });
        return out;
      };
      soups.push({
        name: node.name, nodeIndex, skin: node.skin, material: p.material, parent: json.nodes.findIndex((n) => (n.children || []).includes(nodeIndex)),
        pos: take('POSITION', 3), nrm: take('NORMAL', 3), uv: take('TEXCOORD_0', 2), joints: take('JOINTS_0', 4), weights: take('WEIGHTS_0', 4),
      });
    }
  });
  return soups;
}

export function islands(soup) {
  const id = new Map();
  const parent = [];
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const n = soup.pos.length / 3;
  const vk = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(soup.pos[3 * i] * 1e3)},${Math.round(soup.pos[3 * i + 1] * 1e3)},${Math.round(soup.pos[3 * i + 2] * 1e3)}`;
    if (!id.has(k)) { id.set(k, parent.length); parent.push(parent.length); }
    vk[i] = id.get(k);
  }
  for (let t = 0; t < n; t += 3) { const a = find(vk[t]); parent[find(vk[t + 1])] = a; parent[find(vk[t + 2])] = a; }
  const groups = new Map();
  for (let t = 0; t < n / 3; t++) {
    const r = find(vk[3 * t]);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(t);
  }
  return [...groups.values()].map((tris) => {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (const t of tris) for (let v = 0; v < 3; v++) for (let a = 0; a < 3; a++) {
      const x = soup.pos[(3 * t + v) * 3 + a];
      if (x < mn[a]) mn[a] = x;
      if (x > mx[a]) mx[a] = x;
    }
    return { tris, min: mn, max: mx };
  }).sort((a, b) => b.tris.length - a.tris.length);
}

export function colormap(file) {
  const raw = execFileSync('convert', [file, '-depth', '8', 'rgb:-'], { maxBuffer: 1 << 26 });
  const w = Number(execFileSync('identify', ['-format', '%w', file]).toString());
  return (u, v) => {
    const x = Math.min(w - 1, Math.max(0, Math.floor(u * w)));
    const y = Math.min(w - 1, Math.max(0, Math.floor(v * w)));
    const o = (y * w + x) * 3;
    return [raw[o], raw[o + 1], raw[o + 2]];
  };
}

export function subsetSoup(soup, tris) {
  const pick = (arr, n) => {
    if (!arr) return null;
    const out = new Float64Array(tris.length * 3 * n);
    tris.forEach((t, k) => out.set(arr.subarray(t * 3 * n, t * 3 * n + 3 * n), k * 3 * n));
    return out;
  };
  return { ...soup, pos: pick(soup.pos, 3), nrm: pick(soup.nrm, 3), uv: pick(soup.uv, 2), joints: pick(soup.joints, 4), weights: pick(soup.weights, 4) };
}

export function mergeSoups(list) {
  const cat = (key) => {
    if (list.some((s) => !s[key])) return null;
    const total = list.reduce((s, x) => s + x[key].length, 0);
    const out = new Float64Array(total);
    let o = 0;
    for (const s of list) { out.set(s[key], o); o += s[key].length; }
    return out;
  };
  return { ...list[0], pos: cat('pos'), nrm: cat('nrm'), uv: cat('uv'), joints: cat('joints'), weights: cat('weights') };
}

export function writeSkinnedPart(file, src, soup, meshName, extras) {
  const sj = src.json;
  const skin = sj.skins[soup.skin];
  const keep = [];
  const visit = (i) => { keep.push(i); for (const c of sj.nodes[i].children || []) if (sj.nodes[c].mesh == null) visit(c); };
  const roots = sj.scenes[sj.scene || 0].nodes;
  for (const r of roots) if (sj.nodes[r].mesh == null) visit(r);
  const remap = new Map(keep.map((old, i) => [old, i]));
  const nodes = keep.map((old) => {
    const { mesh, skin: s, children, ...rest } = sj.nodes[old];
    const kids = (children || []).filter((c) => remap.has(c)).map((c) => remap.get(c));
    return kids.length ? { ...rest, children: kids } : rest;
  });
  const meshNode = nodes.length;
  nodes.push({ name: meshName, mesh: 0, skin: 0 });
  const sceneNodes = roots.filter((r) => remap.has(r)).map((r) => remap.get(r)).concat(meshNode);

  const vcount = soup.pos.length / 3;
  const blobs = [];
  const accessors = [];
  const views = [];
  let offset = 0;
  const add = (typed, type, componentType, target, minmax) => {
    const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, ...(target ? { target } : {}) });
    blobs.push(buf);
    offset += buf.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { blobs.push(Buffer.alloc(pad)); offset += pad; }
    const count = typed.length / SIZE[type];
    accessors.push({ bufferView: views.length - 1, componentType, count, type, ...minmax });
    return accessors.length - 1;
  };
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vcount; i++) for (let a = 0; a < 3; a++) { const x = soup.pos[3 * i + a]; if (x < mn[a]) mn[a] = x; if (x > mx[a]) mx[a] = x; }
  const attributes = { POSITION: add(new Float32Array(soup.pos), 'VEC3', 5126, 34962, { min: mn, max: mx }) };
  if (soup.nrm) attributes.NORMAL = add(new Float32Array(soup.nrm), 'VEC3', 5126, 34962);
  if (soup.uv) attributes.TEXCOORD_0 = add(new Float32Array(soup.uv), 'VEC2', 5126, 34962);
  attributes.JOINTS_0 = add(new Uint16Array(soup.joints), 'VEC4', 5123, 34962);
  attributes.WEIGHTS_0 = add(new Float32Array(soup.weights), 'VEC4', 5126, 34962);
  const ibm = add(new Float32Array(src.accessor(skin.inverseBindMatrices).data), 'MAT4', 5126);
  const bin = Buffer.concat(blobs);

  const json = {
    asset: { version: '2.0', generator: 'tools/chars/parts.mjs', ...(extras ? { extras } : {}) },
    scene: 0,
    scenes: [{ nodes: sceneNodes }],
    nodes,
    meshes: [{ name: meshName, primitives: [{ attributes, material: 0 }] }],
    skins: [{ name: skin.name, joints: skin.joints.map((j) => remap.get(j)), inverseBindMatrices: ibm, ...(skin.skeleton != null ? { skeleton: remap.get(skin.skeleton) } : {}) }],
    materials: [sj.materials[soup.material ?? 0]],
    textures: sj.textures,
    samplers: sj.samplers,
    images: sj.images,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: bin.length }],
  };
  if (!json.samplers) delete json.samplers;
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const c1 = Buffer.alloc(8); c1.writeUInt32LE(js.length, 0); c1.writeUInt32LE(0x4e4f534a, 4);
  const c2 = Buffer.alloc(8); c2.writeUInt32LE(bin.length, 0); c2.writeUInt32LE(0x004e4942, 4);
  writeFileSync(file, Buffer.concat([header, c1, js, c2, bin]));
}
