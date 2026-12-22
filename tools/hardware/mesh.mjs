import { readGlb, readAccessor, worldMatrices } from '../../catalog/tools/glb.mjs';

export const ROOT = new URL('../../', import.meta.url).pathname;
export const workfile = (id) => `${ROOT}kits/workfiles/${id}.glb`;

export function load(path) {
  const glb = readGlb(path), world = worldMatrices(glb.json), prims = [];
  glb.json.nodes.forEach((node, ni) => {
    if (node.mesh === undefined) return;
    const w = world[ni];
    for (const prim of glb.json.meshes[node.mesh].primitives) {
      if (prim.attributes.TEXCOORD_0 === undefined) continue;
      const P = readAccessor(glb, prim.attributes.POSITION).data, N = readAccessor(glb, prim.attributes.NORMAL).data, U = readAccessor(glb, prim.attributes.TEXCOORD_0).data;
      const count = P.length / 3, pos = [], nrm = [], uv = [];
      for (let i = 0; i < count; i++) {
        const [x, y, z] = [P[3 * i], P[3 * i + 1], P[3 * i + 2]];
        pos.push([w[0] * x + w[4] * y + w[8] * z + w[12], w[1] * x + w[5] * y + w[9] * z + w[13], w[2] * x + w[6] * y + w[10] * z + w[14]]);
        nrm.push([N[3 * i], N[3 * i + 1], N[3 * i + 2]]); uv.push([U[2 * i], U[2 * i + 1]]);
      }
      const idx = prim.indices !== undefined ? [...readAccessor(glb, prim.indices).data] : pos.map((_, i) => i);
      prims.push({ prim, world: w, local: [...P].reduce((a, v, i) => (i % 3 ? a[a.length - 1].push(v) : a.push([v]), a), []), pos, nrm, uv, idx });
    }
  });
  return { glb, prims };
}

export function shells(m) {
  const parent = m.pos.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[Math.max(a, b)] = Math.min(a, b); };
  const cell = (i) => [Math.min(15, Math.floor(m.uv[i][0] * 16)), Math.min(3, Math.floor(m.uv[i][1] * 4))];
  const seen = new Map();
  m.pos.forEach((p, i) => { const k = [...p.map((v) => Math.round(v * 2000)), ...cell(i)].join(); if (seen.has(k)) union(i, seen.get(k)); else seen.set(k, i); });
  for (let t = 0; t < m.idx.length; t += 3) { union(m.idx[t], m.idx[t + 1]); union(m.idx[t + 1], m.idx[t + 2]); }
  const groups = new Map();
  m.pos.forEach((p, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, { verts: [], lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
    const g = groups.get(r); g.verts.push(i);
    for (let k = 0; k < 3; k++) { g.lo[k] = Math.min(g.lo[k], p[k]); g.hi[k] = Math.max(g.hi[k], p[k]); }
  });
  return [...groups.values()].map((g) => ({ ...g, cell: cell(g.verts[0]) }));
}
