import { writeFileSync } from 'node:fs';
import { readGlb, writeGlb, readAccessor, worldMatrices } from '../../catalog/tools/glb.mjs';
import { repack, fixBounds } from './mesh-edit.mjs';

const HELP = `leg-stretch.mjs --cut <height> --by <metres> [--from <height>] <workfile.glb> [...]

Raises or lowers a seat or table top without resizing it. Everything at or
above --cut moves up by <metres> (down when negative); everything below is
stretched to fill the gap, normals follow. Take --cut just under the seat
board or table top. With --from, only the part between --from and --cut is
stretched and what lies below --from stays as it is: a foot, wheels, a base.
A mesh node with a scale or turned off the vertical is refused, and mesh data
shared between nodes.`;

export function legStretch(glb, cut, by, from = 0) {
  const { json } = glb;
  if (!(cut > from) || !(cut + by > from)) throw new Error('cut and cut + by must be above from');
  const k = (cut + by - from) / (cut - from);
  const world = worldMatrices(json);
  const nodes = json.nodes.map((node, i) => ({ node, m: world[i] })).filter((n) => n.node.mesh !== undefined && n.m);
  for (const { m } of nodes) {
    const cols = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]];
    if (cols.some((c) => Math.abs(Math.hypot(...c) - 1) > 1e-4)) throw new Error('mesh node with a scale');
    if (Math.abs(m[1]) > 1e-5 || Math.abs(m[9]) > 1e-5 || Math.abs(m[4]) > 1e-5 || Math.abs(m[6]) > 1e-5) throw new Error('mesh node turned off the vertical');
  }
  const replaced = new Map();
  for (const { node, m } of nodes) for (const p of json.meshes[node.mesh].primitives) {
    if (replaced.has(p.attributes.POSITION)) throw new Error('mesh data shared between nodes');
    const d = readAccessor(glb, p.attributes.POSITION).data;
    const out = new Float32Array(d);
    const below = new Uint8Array(d.length / 3);
    for (let i = 0; i < d.length; i += 3) {
      const y = m[5] * d[i + 1] + m[13];
      below[i / 3] = y < cut && y > from ? 1 : 0;
      out[i + 1] = ((y >= cut ? y + by : y > from ? from + (y - from) * k : y) - m[13]) / m[5];
    }
    replaced.set(p.attributes.POSITION, Buffer.from(out.buffer));
    if (p.attributes.NORMAL === undefined) continue;
    const n = readAccessor(glb, p.attributes.NORMAL).data;
    const no = new Float32Array(n);
    for (let i = 0; i < n.length; i += 3) {
      if (!below[i / 3]) continue;
      const x = n[i], y = n[i + 1] / k, z = n[i + 2];
      const l = Math.hypot(x, y, z) || 1;
      no[i] = x / l; no[i + 1] = y / l; no[i + 2] = z / l;
    }
    replaced.set(p.attributes.NORMAL, Buffer.from(no.buffer));
  }
  repack(glb, replaced);
  fixBounds(glb);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const take = (name) => {
    const at = args.indexOf(name);
    if (at < 0) return NaN;
    const v = Number(args[at + 1]);
    args.splice(at, 2);
    return v;
  };
  const cut = take('--cut'), by = take('--by'), from = take('--from') || 0;
  if (!args.length || Number.isNaN(cut) || Number.isNaN(by)) { console.log(HELP); process.exit(1); }
  for (const file of args) {
    const glb = readGlb(file);
    legStretch(glb, cut, by, from);
    writeGlb(file, glb.json, glb.bin, writeFileSync);
    console.log(`${file}: ${from}-${cut} -> ${from}-${(cut + by).toFixed(3)}`);
  }
}
