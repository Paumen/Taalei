import { writeFileSync } from 'node:fs';
import { readGlb, writeGlb, readAccessor } from '../../catalog/tools/glb.mjs';
import { read, VARS } from '../../lint/report.mjs';

const HELP = `glow.mjs [--parts=0,2,5] <workfile.glb> [...]
glow.mjs --list <workfile.glb> [...]

Gives the glowing parts of a model the material named glow, so they keep their
own colour in the dark. A part is a set of touching triangles on the glow band
of kits/colormap.png. Without --parts every such part glows. Name and band are
glow in lint/variables.json. A model that already has the material is refused:
restore it first.
--parts   only these parts, by their number in --list; needs one model
--list    print the parts: number, triangles, middle, size; writes nothing`;

const GLOW = VARS.glow;
const [COL, ROW] = read(VARS.materials).bands[GLOW.band].split(',').map(Number);
const { cols, rows } = VARS.golden.atlas;

function glowParts(glb, prim) {
  const pos = readAccessor(glb, prim.attributes.POSITION).data;
  const uv = readAccessor(glb, prim.attributes.TEXCOORD_0).data;
  const index = readAccessor(glb, prim.indices).data;
  const parent = new Map();
  const root = (k) => {
    while (parent.get(k) !== k) k = parent.get(k);
    return k;
  };
  const key = (v) => [0, 1, 2].map((a) => Math.round(pos[3 * v + a] * 1e4)).join();
  const tris = [];
  for (let t = 0; t < index.length; t += 3) {
    const corners = [index[t], index[t + 1], index[t + 2]];
    const mid = (k) => corners.reduce((s, v) => s + uv[2 * v + k], 0) / 3;
    if (Math.floor(mid(0) * cols) !== COL || Math.floor(mid(1) * rows) !== ROW) continue;
    const keys = corners.map(key);
    keys.forEach((k) => { if (!parent.has(k)) parent.set(k, k); });
    keys.slice(1).forEach((k) => parent.set(root(k), root(keys[0])));
    tris.push({ t: t / 3, corners, at: keys[0] });
  }
  const parts = new Map();
  for (const tri of tris) {
    const r = root(tri.at);
    if (!parts.has(r)) parts.set(r, { tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
    const part = parts.get(r);
    part.tris.push(tri.t);
    for (const v of tri.corners) for (let a = 0; a < 3; a++) {
      part.min[a] = Math.min(part.min[a], pos[3 * v + a]);
      part.max[a] = Math.max(part.max[a], pos[3 * v + a]);
    }
  }
  return [...parts.values()];
}

const glowMaterial = ({ doubleSided, pbrMetallicRoughness: pbr }) => ({
  name: GLOW.name,
  pbrMetallicRoughness: { ...pbr, baseColorFactor: [0, 0, 0, 1] },
  emissiveFactor: [1, 1, 1],
  emissiveTexture: { ...pbr.baseColorTexture },
  doubleSided: Boolean(doubleSided),
  alphaMode: 'OPAQUE',
});

function split(glb, prim, lit) {
  const { json, bin } = glb;
  const accessor = json.accessors[prim.indices];
  const { data } = readAccessor(glb, prim.indices);
  const wide = accessor.componentType === 5125;
  const size = wide ? 4 : 2;
  const start = (json.bufferViews[accessor.bufferView].byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const order = [...Array(data.length / 3).keys()].sort((a, b) => lit.has(a) - lit.has(b));
  order.flatMap((t) => [data[3 * t], data[3 * t + 1], data[3 * t + 2]])
    .forEach((v, i) => bin[wide ? 'writeUInt32LE' : 'writeUInt16LE'](v, start + i * size));
  accessor.count = data.length - 3 * lit.size;
  delete accessor.min;
  delete accessor.max;
  json.accessors.push({ ...accessor, byteOffset: (accessor.byteOffset ?? 0) + accessor.count * size, count: 3 * lit.size });
  return { ...prim, indices: json.accessors.length - 1 };
}

const args = process.argv.slice(2);
const files = args.filter((a) => !a.startsWith('--'));
if (!files.length) {
  console.log(HELP);
  process.exit(args.includes('--help') ? 0 : 1);
}
const only = args.find((a) => a.startsWith('--parts='))?.slice(8).split(',').map(Number);
if (only && files.length > 1) throw new Error('--parts needs one model');

for (const file of files) {
  const glb = readGlb(file);
  glb.bin = Buffer.from(glb.bin);
  const { json } = glb;
  if (json.materials.some((m) => m.name === GLOW.name)) throw new Error(`${file}: already has the material ${GLOW.name}`);
  const found = json.meshes.flatMap((mesh) => mesh.primitives
    .filter((p) => json.materials[p.material]?.pbrMetallicRoughness?.baseColorTexture && p.attributes.TEXCOORD_0 !== undefined)
    .map((prim) => ({ mesh, prim, parts: glowParts(glb, prim) })))
    .filter(({ parts }) => parts.length);
  if (found.length !== 1) throw new Error(`${file}: ${found.length} meshes with the ${GLOW.band} band, not 1`);
  const [{ mesh, prim, parts }] = found;
  if (args.includes('--list')) {
    const f = (v) => v.map((n) => n.toFixed(2)).join(' ');
    console.log(file);
    parts.forEach((p, i) => console.log(`  ${i}  ${p.tris.length} triangles  middle ${f(p.min.map((m, a) => (m + p.max[a]) / 2))}  size ${f(p.min.map((m, a) => p.max[a] - m))}`));
    continue;
  }
  const missing = only?.filter((i) => !parts[i]);
  if (missing?.length) throw new Error(`${file}: no part ${missing.join(', ')}`);
  const lit = new Set((only ?? [...parts.keys()]).flatMap((i) => parts[i].tris));
  const material = glowMaterial(json.materials[prim.material]);
  const whole = lit.size * 3 === json.accessors[prim.indices].count;
  if (whole && json.materials.length === 1) json.materials = [material];
  else {
    json.materials.push(material);
    const lamp = whole ? prim : split(glb, prim, lit);
    lamp.material = json.materials.length - 1;
    if (!whole) mesh.primitives.push(lamp);
  }
  writeGlb(file, json, glb.bin, writeFileSync);
  console.log(`${file}: ${lit.size} triangles glow`);
}
