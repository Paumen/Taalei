#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { writeGlb } from '../../catalog/tools/glb.mjs';
import { join } from './shapes.mjs';
import { PIECES, BAND, LENGTH } from './pieces.mjs';

const OUT = new URL('../../kits/hardware/', import.meta.url).pathname;
const tone = (n) => 0.5 - 0.45 * Math.max(-1, Math.min(1, -0.25 * n[0] + 0.8 * n[1] + 0.55 * n[2]));

for (const piece of PIECES) {
  const mesh = join(piece.make(LENGTH)), n = mesh.pos.length, [col, row] = BAND[piece.material];
  const bin = Buffer.alloc(n * 32 + Math.ceil(mesh.idx.length / 2) * 4);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  mesh.pos.forEach((p, i) => p.forEach((x, k) => { bin.writeFloatLE(x, i * 12 + k * 4); lo[k] = Math.min(lo[k], Math.fround(x)); hi[k] = Math.max(hi[k], Math.fround(x)); }));
  mesh.nrm.forEach((p, i) => p.forEach((x, k) => bin.writeFloatLE(x, n * 12 + i * 12 + k * 4)));
  mesh.nrm.forEach((p, i) => { bin.writeFloatLE((col + 0.5) / 16, n * 24 + i * 8); bin.writeFloatLE((row + tone(p)) / 4, n * 24 + i * 8 + 4); });
  mesh.idx.forEach((x, i) => bin.writeUInt16LE(x, n * 32 + i * 2));
  const { name, material, kind } = piece;
  const json = {
    asset: { version: '2.0', generator: 'tools/hardware/build.mjs', extras: { hardware: { material, kind } } },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{ name: 'colormap', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 1 }, doubleSided: true }],
    textures: [{ sampler: 0, source: 0, name: 'colormap' }], samplers: [{ minFilter: 9987 }], images: [{ uri: 'Textures/colormap.png', name: 'colormap' }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: n * 12, target: 34962 }, { buffer: 0, byteOffset: n * 12, byteLength: n * 12, target: 34962 },
      { buffer: 0, byteOffset: n * 24, byteLength: n * 8, target: 34962 }, { buffer: 0, byteOffset: n * 32, byteLength: mesh.idx.length * 2, target: 34963 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min: lo, max: hi }, { bufferView: 1, componentType: 5126, count: n, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: n, type: 'VEC2' }, { bufferView: 3, componentType: 5123, count: mesh.idx.length, type: 'SCALAR' },
    ],
  };
  writeGlb(`${OUT}${name}.glb`, json, bin, writeFileSync);
  console.log(name, mesh.idx.length / 3, 'tris', lo.map((v) => v.toFixed(3)).join(' '), '..', hi.map((v) => v.toFixed(3)).join(' '));
}
