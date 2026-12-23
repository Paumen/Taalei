import { writeFileSync } from 'node:fs';
import { readGlb as readBase, readAccessor, writeGlb } from '../../catalog/tools/glb.mjs';
import { execFileSync } from 'node:child_process';

const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

export function readGlb(file) {
  const glb = readBase(file);
  const accessor = (i) => {
    const a = glb.json.accessors[i];
    const { data, width } = readAccessor(glb, i);
    const scale = a.normalized ? { 5121: 255, 5123: 65535 }[a.componentType] : 1;
    return { data: scale === 1 ? data : data.map((x) => x / scale), n: width };
  };
  return { json: glb.json, accessor };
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
  const n = soup.pos.length / 3;
  const parent = Array.from({ length: n / 3 }, (_, t) => t);
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const vk = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(soup.pos[3 * i] * 1e3)},${Math.round(soup.pos[3 * i + 1] * 1e3)},${Math.round(soup.pos[3 * i + 2] * 1e3)}`;
    if (!id.has(k)) id.set(k, id.size);
    vk[i] = id.get(k);
  }
  const edges = new Map();
  for (let i = 0; i < n; i++) {
    const a = vk[i], b = vk[i % 3 === 2 ? i - 2 : i + 1], t = Math.floor(i / 3), k = a < b ? `${a},${b}` : `${b},${a}`;
    if (edges.has(k)) parent[find(t)] = find(edges.get(k)); else edges.set(k, t);
  }
  const groups = new Map();
  for (let t = 0; t < n / 3; t++) {
    const r = find(t);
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
  const indices = soup.index ? add(vcount > 65535 ? new Uint32Array(soup.index) : new Uint16Array(soup.index), 'SCALAR', vcount > 65535 ? 5125 : 5123, 34963) : null;
  const ibm = add(new Float32Array(src.accessor(skin.inverseBindMatrices).data), 'MAT4', 5126);
  const bin = Buffer.concat(blobs);

  const json = {
    asset: { version: '2.0', generator: 'tools/chars/parts.mjs', ...(extras ? { extras } : {}) },
    scene: 0,
    scenes: [{ nodes: sceneNodes }],
    nodes,
    meshes: [{ name: meshName, primitives: [{ attributes, ...(indices != null ? { indices } : {}), material: 0 }] }],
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
  writeGlb(file, json, bin, writeFileSync);
}
