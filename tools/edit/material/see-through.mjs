import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, readAccessor } from '../../../catalog/tools/glb.mjs';
import { read, VARS } from '../../../lint/report.mjs';
import { glassMaterial, isSeeThrough } from '../../../lint/rules.mjs';

const HELP = `see-through.mjs [--double | --single] <workfile.glb> [...]
see-through.mjs --all

Makes the glass of a model see-through. Every triangle on the glass band of
kits/colormap.png, and every part with an alpha material but smoke, moves to a node
named glass, a child of the node it came from, so it moves along in an
animation. A model that is all glass becomes that one node. The material is
glass in lint/variables.json, the same for every model.
--double   show the back of the panes too
--single   show only the front; the default for a new glass part
--all      write the settings from lint/variables.json into every see-through
           workfile again; each keeps its own single or double side`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const GLASS = VARS.glass;
const CELL = read(VARS.materials).bands[GLASS.band].split(',').map(Number);
const { cols, rows } = VARS.golden.atlas;

const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const COMPONENT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

function pick(glb, prim, keep) {
  const { json } = glb;
  const index = readAccessor(glb, prim.indices).data;
  const from = [];
  const at = new Map();
  const out = [];
  for (let t = 0; t < index.length; t += 3) {
    if (!keep(t / 3)) continue;
    for (let k = 0; k < 3; k++) {
      const v = index[t + k];
      if (!at.has(v)) { at.set(v, from.length); from.push(v); }
      out.push(at.get(v));
    }
  }
  const attributes = {};
  for (const [name, i] of Object.entries(prim.attributes)) {
    const { data, width } = readAccessor(glb, i);
    const a = json.accessors[i];
    const rows = new COMPONENT[a.componentType](from.length * width);
    from.forEach((v, n) => { for (let k = 0; k < width; k++) rows[n * width + k] = data[v * width + k]; });
    attributes[name] = addAccessor(glb, rows, { componentType: a.componentType, type: a.type, normalized: a.normalized }, 34962, name === 'POSITION' && width);
  }
  const ids = from.length > 65535 ? Uint32Array.from(out) : Uint16Array.from(out);
  return { ...prim, attributes, indices: addAccessor(glb, ids, { componentType: from.length > 65535 ? 5125 : 5123, type: 'SCALAR' }, 34963) };
}


function addAccessor(glb, data, { componentType, type, normalized }, target, bounds) {
  const { json } = glb;
  const pad = Buffer.alloc((4 - (glb.bin.length % 4)) % 4);
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  json.bufferViews.push({ buffer: 0, byteOffset: glb.bin.length + pad.length, byteLength: bytes.length, target });
  glb.bin = Buffer.concat([glb.bin, pad, bytes]);
  const accessor = { bufferView: json.bufferViews.length - 1, componentType, count: data.length / WIDTH[type], type };
  if (normalized) accessor.normalized = true;
  if (bounds) {
    accessor.min = Array(bounds).fill(Infinity);
    accessor.max = Array(bounds).fill(-Infinity);
    data.forEach((v, i) => {
      accessor.min[i % bounds] = Math.min(accessor.min[i % bounds], v);
      accessor.max[i % bounds] = Math.max(accessor.max[i % bounds], v);
    });
  }
  json.accessors.push(accessor);
  return json.accessors.length - 1;
}

function glassTriangles(glb, prim) {
  const count = glb.json.accessors[prim.indices].count / 3;
  if (isSeeThrough(glb.json.materials[prim.material])) return new Set(Array(count).keys());
  if (prim.attributes.TEXCOORD_0 === undefined) return new Set();
  const uv = readAccessor(glb, prim.attributes.TEXCOORD_0).data;
  const index = readAccessor(glb, prim.indices).data;
  const mid = (t, k) => (uv[2 * index[t * 3] + k] + uv[2 * index[t * 3 + 1] + k] + uv[2 * index[t * 3 + 2] + k]) / 3;
  return new Set([...Array(count).keys()].filter((t) => Math.floor(mid(t, 0) * cols) === CELL[0] && Math.floor(mid(t, 1) * rows) === CELL[1]));
}

function renumber(json, list, uses) {
  const at = new Map();
  const kept = [];
  (json[list] ?? []).forEach((item, i) => {
    if (!uses.some((u) => u.has(i))) return;
    at.set(i, kept.length);
    kept.push(item);
  });
  if (kept.length) json[list] = kept;
  else delete json[list];
  return at;
}

function dropUnused(glb) {
  const { json } = glb;
  const meshes = renumber(json, 'meshes', [new Set(json.nodes.map((n) => n.mesh))]);
  for (const n of json.nodes) if (n.mesh !== undefined) n.mesh = meshes.get(n.mesh);
  const prims = json.meshes.flatMap((m) => m.primitives);
  const materials = renumber(json, 'materials', [new Set(prims.map((p) => p.material))]);
  for (const p of prims) p.material = materials.get(p.material);
  if (!json.materials.some((m) => m.pbrMetallicRoughness?.baseColorTexture)) for (const list of ['textures', 'images', 'samplers']) delete json[list];
  const samplers = (json.animations ?? []).flatMap((a) => a.samplers);
  const holders = [
    ...prims.flatMap((p) => [[p, 'indices'], ...Object.keys(p.attributes).map((k) => [p.attributes, k]), ...(p.targets ?? []).flatMap((t) => Object.keys(t).map((k) => [t, k]))]),
    ...samplers.flatMap((s) => [[s, 'input'], [s, 'output']]),
    ...(json.skins ?? []).filter((s) => s.inverseBindMatrices !== undefined).map((s) => [s, 'inverseBindMatrices']),
  ];
  const accessors = renumber(json, 'accessors', [new Set(holders.map(([o, k]) => o[k]))]);
  for (const [o, k] of holders) o[k] = accessors.get(o[k]);
  const viewed = json.accessors.flatMap((a) => [a, a.sparse?.indices, a.sparse?.values]).concat(json.images ?? []).filter((o) => o?.bufferView !== undefined);
  const old = json.bufferViews;
  const views = renumber(json, 'bufferViews', [new Set(viewed.map((o) => o.bufferView))]);
  for (const o of viewed) o.bufferView = views.get(o.bufferView);
  const chunks = [];
  let size = 0;
  json.bufferViews = json.bufferViews.map((v) => {
    const pad = (4 - (size % 4)) % 4;
    const start = v.byteOffset ?? 0;
    chunks.push(Buffer.alloc(pad), glb.bin.subarray(start, start + v.byteLength));
    size += pad + v.byteLength;
    return { ...v, byteOffset: size - v.byteLength };
  });
  if (old.length) json.buffers = [{ byteLength: size }];
  glb.bin = Buffer.concat(chunks);
}

function convert(file, side) {
  const glb = readGlb(file);
  const { json } = glb;
  const before = (json.materials ?? []).find(isSeeThrough);
  const double = side === undefined ? Boolean(before?.doubleSided) : side;
  json.materials.push(glassMaterial(VARS, double));
  const glass = json.materials.length - 1;
  let moved = 0;
  json.nodes.slice().forEach((node, ni) => {
    if (node.mesh === undefined) return;
    if (json.nodes.filter((n) => n.mesh === node.mesh).length > 1) throw new Error(`${file}: two nodes share a mesh`);
    const mesh = json.meshes[node.mesh];
    const parts = [];
    const rest = [];
    for (const prim of mesh.primitives) {
      const tris = glassTriangles(glb, prim);
      if (!tris.size) { rest.push(prim); continue; }
      moved += tris.size;
      const part = pick(glb, prim, (t) => tris.has(t));
      delete part.attributes.TEXCOORD_0;
      parts.push({ ...part, material: glass });
      if (tris.size < json.accessors[prim.indices].count / 3) rest.push(pick(glb, prim, (t) => !tris.has(t)));
    }
    if (!parts.length) return;
    if (parts.length > 1) throw new Error(`${file}: ${node.name} has glass in ${parts.length} primitives`);
    if (!rest.length) {
      node.name = GLASS.name;
      json.meshes[node.mesh] = { ...mesh, name: GLASS.name, primitives: parts };
      return;
    }
    mesh.primitives = rest;
    json.meshes.push({ name: GLASS.name, primitives: parts });
    json.nodes.push({ name: GLASS.name, mesh: json.meshes.length - 1 });
    json.nodes[ni].children = [...(node.children ?? []), json.nodes.length - 1];
  });
  if (!moved) return null;
  dropUnused(glb);
  writeGlb(file, json, glb.bin, writeFileSync);
  return { moved, double };
}

const args = process.argv.slice(2);
if (!args.length || args.includes('--help')) {
  console.log(HELP);
  process.exit(args.length ? 0 : 1);
}
const side = args.includes('--double') ? true : args.includes('--single') ? false : undefined;
let files = args.filter((a) => !a.startsWith('--'));
if (args.includes('--all')) {
  const { models } = read('catalog/data/tags.json').tags.find((t) => t.id === GLASS.tag);
  files = models.map((id) => join(ROOT, VARS.golden.workfiles, `${id}.glb`));
}
for (const file of files) {
  if (!existsSync(file)) throw new Error(`no such file: ${file}`);
  const done = convert(file, side);
  console.log(done ? `${file}: ${done.moved} glass triangles, ${done.double ? 'double' : 'single'} sided` : `${file}: no glass`);
}
