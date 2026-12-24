#!/usr/bin/env node
import { readdirSync, writeFileSync } from 'node:fs';
import { readGlb, writeGlb, readAccessor, cross, sub, norm } from '../../catalog/tools/glb.mjs';
import { read, VARS } from '../../lint/report.mjs';
import { load, shells, workfile, ROOT } from './mesh.mjs';

const LIT = read(VARS.materials).bands[VARS.glow.band];

function shade(mesh) {
  const nrm = mesh.pos.map(() => [0, 0, 0]);
  for (let t = 0; t < mesh.idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => mesh.pos[mesh.idx[t + j]]);
    const n = cross(sub(b, a), sub(c, a));
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) nrm[mesh.idx[t + j]][k] += n[k];
  }
  return { ...mesh, nrm: nrm.map(norm) };
}

const pieces = new Map();
const piece = (name) => {
  if (!pieces.has(name)) {
    const { glb, prims } = load(`${ROOT}kits/workfiles/taalei-kit/${name}.glb`);
    const p = { ...prims[0], idx: prims.flatMap((q) => q.idx) }, idx = [], { back } = glb.json.asset.extras.hardware;
    for (let t = 0; t < p.idx.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => p.pos[p.idx[t + j]]), n = cross(sub(b, a), sub(c, a)), l = Math.hypot(...n);
      if (l < 1e-10 || (!back && Math.max(a[2], b[2], c[2]) < 0.0005 && n[2] < -0.9 * l)) continue;
      idx.push(p.idx[t], p.idx[t + 1], p.idx[t + 2]);
    }
    const keep = [...new Set(idx)], at = new Map(keep.map((v, i) => [v, i]));
    pieces.set(name, { ...p, pos: keep.map((v) => p.pos[v]), uv: keep.map((v) => p.uv[v]), idx: idx.map((v) => at.get(v)), ...glb.json.asset.extras.hardware });
  }
  return pieces.get(name);
};

function shape(p, slot) {
  let pos = p.pos;
  let idx = p.idx;
  if (slot.mirror) { pos = pos.map(([x, y, z]) => [-x, y, z]); idx = idx.flatMap((_, i, a) => (i % 3 ? [] : [a[i], a[i + 2], a[i + 1]])); }
  const { right, out, at } = slot, up = cross(out, right);
  const m = (v) => [0, 1, 2].map((k) => right[k] * v[0] + up[k] * v[1] + out[k] * v[2]);
  pos = pos.map((v) => m(v).map((x, k) => x + at[k]));
  return { pos, idx, uv: p.uv, nrm: shade({ pos, idx }).nrm };
}

export const placed = (slot) => shape(piece(slot.piece), slot);
export const footprint = (slot) => placed(slot).pos;

function pick({ pos, idx, uv, nrm }, lit) {
  const ids = idx.filter((_, i) => (uv[idx[i - (i % 3)]].map((x, k) => Math.floor(x * [16, 4][k])).join() === LIT) === lit);
  const keep = [...new Set(ids)], at = new Map(keep.map((v, i) => [v, i]));
  return { pos: keep.map((v) => pos[v]), idx: ids.map((v) => at.get(v)), uv: keep.map((v) => uv[v]), nrm: keep.map((v) => nrm[v]) };
}

function invert(w) {
  const r = [[w[0], w[4], w[8]], [w[1], w[5], w[9]], [w[2], w[6], w[10]]];
  const det = r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1]) - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0]) + r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0]);
  const c = (a, b) => (r[(a + 1) % 3][(b + 1) % 3] * r[(a + 2) % 3][(b + 2) % 3] - r[(a + 1) % 3][(b + 2) % 3] * r[(a + 2) % 3][(b + 1) % 3]) / det;
  const inv = [0, 1, 2].map((i) => [0, 1, 2].map((j) => c(j, i)));
  return { point: (v) => inv.map((row) => row[0] * (v[0] - w[12]) + row[1] * (v[1] - w[13]) + row[2] * (v[2] - w[14])), dir: (v) => inv.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]) };
}

export function fit(id, slots) {
  const { glb, prims } = load(workfile(id)), { json } = glb;
  slots ??= json.asset.extras?.hardware ?? [];
  const taken = new Set();
  for (const { prim } of prims) for (const [k, a] of Object.entries(prim.attributes)) {
    if (taken.has(a)) prim.attributes[k] = json.accessors.push({ ...json.accessors[a] }) - 1;
    taken.add(prim.attributes[k]);
  }
  const edits = prims.map((p) => {
    const used = new Set(p.idx);
    return { p, gone: new Set(), add: [], parts: shells(p).filter((o) => o.verts.some((v) => used.has(v))) };
  });
  const glow = edits.find(({ p }) => json.materials[p.prim.material]?.name === VARS.glow.name);
  for (const slot of slots) {
    let home = edits.find((e) => e !== glow) ?? glow, lit = false;
    const now = new Set();
    const [lo, hi] = slot.box ?? [[0, 0, 0], [-1, -1, -1]];
    for (const e of edits) for (const o of e.parts) {
      if (![0, 1, 2].every((k) => o.lo[k] >= lo[k] - 0.001 && o.hi[k] <= hi[k] + 0.001)) continue;
      for (const v of o.verts) { e.gone.add(v); now.add(`${edits.indexOf(e)}:${v}`); }
      if (e === glow) lit = true;
      else home = e;
    }
    const O = slot.out, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let F = slot.face ?? Infinity;
    if (slot.cut) {
      const inside = (v) => [0, 1, 2].every((k) => v[k] >= lo[k] - 0.001 && v[k] <= hi[k] + 0.001), cand = [];
      for (const e of edits) for (let t = 0; t < e.p.idx.length; t += 3) {
        const ids = [0, 1, 2].map((j) => e.p.idx[t + j]), v = ids.map((i) => e.p.pos[i]);
        if (ids.some((i) => e.gone.has(i)) || !v.every(inside)) continue;
        if (slot.skip?.some(([a, b]) => e.parts.some((o) => o.verts.includes(ids[0]) && [0, 1, 2].every((k) => o.lo[k] >= a[k] - 0.001 && o.hi[k] <= b[k] + 0.001)))) continue;
        cand.push([e, t, ids]);
        const d = v.map((x) => dot(x, O)), n = cross(v[1].map((x, k) => x - v[0][k]), v[2].map((x, k) => x - v[0][k]));
        if (slot.face === undefined && Math.max(...d) - Math.min(...d) < 0.0005 && dot(n, O) > 0.95 * Math.hypot(...n)) F = Math.min(F, d[0]);
      }
      if (F === Infinity) F = dot(slot.at, O);
      for (const [e, t, ids] of cand) {
        const p = e.p;
        if (ids.every((i) => Math.abs(dot(p.pos[i], O) - F) < 0.0008)) continue;
        for (let j = 0; j < 3; j++) {
          const i = ids[j], n = p.pos.length;
          p.pos.push(p.pos[i]); p.local.push(p.local[i]); p.nrm.push(p.nrm[i]); p.uv.push(p.uv[i]);
          p.idx[t + j] = n; e.gone.add(n); now.add(`${edits.indexOf(e)}:${n}`);
        }
        home = e;
      }
    }
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [0, 1, 2].map((k) => ((i >> k) & 1 ? hi[k] : lo[k])));
    const P = slot.cut ? (F === Infinity ? dot(slot.at, O) : F) : slot.through ? dot(slot.at, O) : Math.min(...corners.map((c) => dot(c, O)));
    const onto = (v) => { const d = dot(v, O) - P; return v.map((x, k) => x - d * O[k]); };
    for (const e of edits) {
      if (!slot.box || slot.patch === false) break;
      const p = e.p;
      const face = [];
      for (let t = 0; t < p.idx.length; t += 3) {
        if (!now.has(`${edits.indexOf(e)}:${p.idx[t]}`)) continue;
        const tri = [0, 1, 2].map((j) => p.pos[p.idx[t + j]]), n = cross(tri[1].map((v, k) => v - tri[0][k]), tri[2].map((v, k) => v - tri[0][k]));
        if (dot(n, O) > 0.5 * Math.hypot(...n)) face.push(tri);
      }
      const R = slot.right, U = cross(O, R), flat = face.length || slot.patch === true ? [...now].filter((k) => +k.split(':')[0] === edits.indexOf(e)).map((k) => onto(p.pos[+k.split(':')[1]])) : [];
      if (!flat.length) continue;
      const span = (A) => [Math.min(...flat.map((v) => dot(v, A))) - 0.0005, Math.max(...flat.map((v) => dot(v, A))) + 0.0005];
      let [r0, r1] = span(R), [u0, u1] = span(U);
      if (slot.clip) { const c = (A) => slot.clip.map((v) => dot(v, A)).sort((x, y) => x - y); const [a0, a1] = c(R), [b0, b1] = c(U); [r0, r1, u0, u1] = [Math.max(r0, a0), Math.min(r1, a1), Math.max(u0, b0), Math.min(u1, b1)]; }
      const at = (a, b) => [0, 1, 2].map((k) => (P - 0.0003) * O[k] + a * R[k] + b * U[k]);
      const covered = (a, b) => { const x = [a, b]; for (const { p, gone } of edits) for (let t = 0; t < p.idx.length; t += 3) { const ids = [0, 1, 2].map((j) => p.idx[t + j]); if (ids.some((i) => gone.has(i) || Math.abs(dot(p.pos[i], O) - P) > 0.004 || dot(p.nrm[i], O) < 0.7)) continue; const v = ids.map((i) => [dot(p.pos[i], R), dot(p.pos[i], U)]); const sd = [0, 1, 2].map((j) => { const [m, n] = [v[j], v[(j + 1) % 3]]; return (n[0] - m[0]) * (x[1] - m[1]) - (n[1] - m[1]) * (x[0] - m[0]); }); if (sd.every((z) => z >= -1e-9) || sd.every((z) => z <= 1e-9)) return true; } return false; };
      const rm = (r0 + r1) / 2, um = (u0 + u1) / 2;
      const pull = (v, mid, test) => { for (let w = v; Math.abs(w - mid) > 0.002; w += Math.sign(mid - w) * 0.0005) if (test(w)) return w; return v; };
      const quad = [at(r0, u0), at(r1, u0), at(r1, u1), at(r0, u1)], d = dot(cross(quad[1].map((x, k) => x - quad[0][k]), quad[2].map((x, k) => x - quad[0][k])), O) > 0;
      const holes = d ? [[quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]] : [[quad[0], quad[2], quad[1]], [quad[0], quad[3], quad[2]]];
      const mid = onto([0, 1, 2].map((k) => (lo[k] + hi[k]) / 2)), inside = (v) => [0, 1, 2].every((k) => v[k] > lo[k] - 0.001 && v[k] < hi[k] + 0.001);
      const near = [];
      for (const { p, gone } of edits) for (let i = 0; i < p.pos.length; i++) {
        if (gone.has(i) || Math.abs(dot(p.pos[i], O) - P) > 0.004 || dot(p.nrm[i], O) < 0.7) continue;
        const dd = Math.hypot(...onto(p.pos[i]).map((x, k) => x - mid[k]));
        if (!inside(p.pos[i])) near.push([dd, p.uv[i], onto(p.pos[i])]);
      }
      if (!near.length) continue;
      near.sort((a, b) => a[0] - b[0]).splice(Math.max(12, near.filter(([dd]) => dd < 0.08).length));
      const cellOf = (q) => q.map((x) => x.toFixed(2)).join(), votes = new Map();
      for (const [, q] of near) votes.set(cellOf(q), (votes.get(cellOf(q)) ?? 0) + 1);
      const cell = (q) => `${Math.floor(q[0] * 16)},${Math.floor(q[1] * 4)}`, around = new Map(), rc = (r0 + r1) / 2, uc = (u0 + u1) / 2;
      for (const [a, b] of [[r0 - 0.004, uc], [r1 + 0.004, uc], [rc, u0 - 0.004], [rc, u1 + 0.004]]) {
        const q = at(a, b);
        for (const { p, gone } of edits) for (let t = 0; t < p.idx.length; t += 3) {
          const ids = [0, 1, 2].map((j) => p.idx[t + j]);
          if (ids.some((i) => gone.has(i) || Math.abs(dot(p.pos[i], O) - P) > 0.004 || dot(p.nrm[i], O) < 0.7)) continue;
          const v = ids.map((i) => [dot(p.pos[i], R), dot(p.pos[i], U)]), x = [dot(q, R), dot(q, U)];
          const side = [0, 1, 2].map((j) => { const [m, n] = [v[j], v[(j + 1) % 3]]; return (n[0] - m[0]) * (x[1] - m[1]) - (n[1] - m[1]) * (x[0] - m[0]); });
          if (side.every((z) => z >= -1e-9) || side.every((z) => z <= 1e-9)) { const c = cell(p.uv[ids[0]]); around.set(c, (around.get(c) ?? 0) + 1); }
        }
      }
      const want = [...around].sort((a, b) => b[1] - a[1])[0]?.[0];
      const ranked = [...votes].sort((a, b) => b[1] - a[1]), top = (want && ranked.find(([k]) => cell(k.split(',').map(Number)) === want)?.[0]) ?? ranked[0][0];
      const uv = slot.uv ?? near.filter(([, q]) => cellOf(q) === top).sort((a, b) => a[0] - b[0])[0][1];
      const grid = []; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) grid.push(covered(r0 + ((r1 - r0) * i) / 6, u0 + ((u1 - u0) * j) / 6));
      if (!grid.some(Boolean)) continue;
      [r0, r1] = [r0, r1].map((v) => (covered(v, um) ? v : pull(v, rm, (w) => covered(w, um))));
      [u0, u1] = [u0, u1].map((v) => (covered(rm, v) ? v : pull(v, um, (w) => covered(rm, w))));
      const q2 = [at(r0, u0), at(r1, u0), at(r1, u1), at(r0, u1)];
      holes.splice(0, 2, ...(d ? [[q2[0], q2[1], q2[2]], [q2[0], q2[2], q2[3]]] : [[q2[0], q2[2], q2[1]], [q2[0], q2[3], q2[2]]]));
      const pos = holes.flat();
      const pool = near.filter(([dd, q]) => dd < 0.08 && q.every((x, k) => Math.floor(x * [16, 4][k]) === Math.floor(uv[k] * [16, 4][k])));
      const lerp = (v) => { const x = [dot(v, R), dot(v, U)]; for (const { p, gone } of edits) for (let t = 0; t < p.idx.length; t += 3) { const ids = [0, 1, 2].map((j) => p.idx[t + j]); if (ids.some((i) => gone.has(i) || Math.abs(dot(p.pos[i], O) - P) > 0.004 || dot(p.nrm[i], O) < 0.7)) continue; if (ids.some((i) => !p.uv[i])) continue; const w = ids.map((i) => [dot(p.pos[i], R), dot(p.pos[i], U)]); const area = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); const A = area(...w); if (Math.abs(A) < 1e-12) continue; const l = [area(x, w[1], w[2]) / A, area(w[0], x, w[2]) / A, area(w[0], w[1], x) / A]; if (l.some((z) => z < -1e-6)) continue; const q = [0, 1].map((k) => l.reduce((s, z, j) => s + z * p.uv[ids[j]][k], 0)); if (q.every((z, k) => Math.floor(z * [16, 4][k]) === Math.floor(uv[k] * [16, 4][k]))) return q; } return null; };
      const shade = (v) => lerp(v) ?? pool.reduce((b, n) => { const d = Math.hypot(...n[2].map((x, k) => x - v[k])); return d < b[0] ? [d, n[1]] : b; }, [Infinity, uv])[1];
      e.add.push({ pos, idx: pos.map((_, i) => i), uv: pos.map(shade), nrm: pos.map(() => slot.out) });
      for (const c of slot.caps ?? []) { const [a0, a1, a2, a3] = c.q, f = dot(cross(a1.map((x, k) => x - a0[k]), a2.map((x, k) => x - a0[k])), c.n) > 0, tp = f ? [a0, a1, a2, a0, a2, a3] : [a0, a2, a1, a0, a3, a2]; e.add.push({ pos: tp, idx: tp.map((_, i) => i), uv: tp.map(() => uv), nrm: tp.map(() => c.n) }); }
      const near2 = (v) => [0, 1, 2].every((k) => v[k] > lo[k] - 0.015 && v[k] < hi[k] + 0.015);
      for (const { p, gone } of edits) {
        const flatAt = new Map();
        for (let t = 0; t < p.idx.length; t += 3) {
          const tri = [0, 1, 2].map((j) => p.pos[p.idx[t + j]]), n = cross(tri[1].map((v, k) => v - tri[0][k]), tri[2].map((v, k) => v - tri[0][k])), c = dot(n, O) / (Math.hypot(...n) || 1);
          for (const v of tri) { const k = v.map((x) => x.toFixed(4)).join(); flatAt.set(k, Math.min(flatAt.get(k) ?? 1, c)); }
        }
        for (let i = 0; i < p.pos.length; i++) {
        if (gone.has(i) || Math.abs(dot(p.pos[i], O) - P) > 0.004 || dot(p.nrm[i], O) < 0.7 || !near2(onto(p.pos[i]))) continue;
        if (flatAt.get(p.pos[i].map((x) => x.toFixed(4)).join()) > 0.999) p.nrm[i] = [...O];
        }
        const cellOk = (q) => q.every((x, k) => Math.floor(x * [16, 4][k]) === Math.floor(uv[k] * [16, 4][k]));
        for (let t = 0; t < p.idx.length; t += 3) {
          const ids = [0, 1, 2].map((j) => p.idx[t + j]);
          if (ids.some((i) => gone.has(i) || Math.abs(dot(p.pos[i], O) - P) > 0.004 || dot(p.nrm[i], O) < 0.7 || !inside(onto(p.pos[i])) || !cellOk(p.uv[i]))) continue;
          ids.forEach((i, j) => { p.idx[t + j] = p.pos.length; p.pos.push(p.pos[i]); p.local.push(p.local[i]); p.nrm.push([...O]); p.uv.push(shade(p.pos[i])); });
        }
      }
    }
    if (slot.bare) continue;
    const kept = edits.flatMap((e) => { const out = []; for (let t = 0; t < e.p.idx.length; t += 3) if (!e.gone.has(e.p.idx[t])) out.push([0, 1, 2].map((j) => e.p.pos[e.p.idx[t + j]])); for (const a of e.add) for (let t = 0; t < a.idx.length; t += 3) out.push([0, 1, 2].map((j) => a.pos[a.idx[t + j]])); return out; });
    const raw = piece(slot.piece), feet = raw.pos.map((v, i) => [v, i]).filter(([v]) => v[2] < 0.003).map(([, i]) => i);
    const probe = shape(raw, { ...slot, at: [0, 0, 0] }), ax = slot.out[0] ? 0 : 2, dir = slot.out[ax], [u, w] = ax === 0 ? [1, 2] : [0, 1];
    const lift = [];
    for (const i of feet.filter((_, n) => n % 3 === 0)) {
      const f = probe.pos[i].map((x, k) => x + slot.at[k]);
      let best = null;
      for (const [a, b, c] of kept) {
        const den = (b[u] - a[u]) * (c[w] - a[w]) - (b[w] - a[w]) * (c[u] - a[u]);
        if (Math.abs(den) < 1e-12) continue;
        const q = [[b, c], [c, a], [a, b]].map(([p1, p2]) => ((p1[u] - f[u]) * (p2[w] - f[w]) - (p1[w] - f[w]) * (p2[u] - f[u])) / den);
        if (q.some((x) => x < 0)) continue;
        const d = (q[0] * a[ax] + q[1] * b[ax] + q[2] * c[ax] - f[ax]) * dir;
        if (d < 0.08 && d > -0.03 && (best === null || d > best)) best = d;
      }
      if (best !== null) lift.push(best);
    }
    if (lift.length && !slot.sunk) slot.at[ax] = +(slot.at[ax] + dir * Math.max(...lift)).toFixed(4);
    const made = shape(raw, slot);
    if (lit && home !== glow) { home.add.push(pick(made, false)); glow.add.push(pick(made, true)); }
    else home.add.push(made);
    slot.box = [[0, 1, 2].map((k) => +Math.min(...made.pos.map((v) => v[k])).toFixed(4)), [0, 1, 2].map((k) => +Math.max(...made.pos.map((v) => v[k])).toFixed(4))];
  }
  const data = new Map();
  for (const { p, gone, add } of edits) {
    if (!add.length) continue;
    const map = new Map(), pos = [], nrm = [], uv = [], idx = [];
    for (let t = 0; t < p.idx.length; t += 3) {
      if (gone.has(p.idx[t])) continue;
      for (let j = 0; j < 3; j++) {
        const i = p.idx[t + j];
        if (!map.has(i)) { map.set(i, pos.length); pos.push(p.local[i]); nrm.push(p.nrm[i]); uv.push(p.uv[i]); }
        idx.push(map.get(i));
      }
    }
    const inv = invert(p.world);
    for (const a of add) {
      const base = pos.length;
      a.pos.forEach((v, i) => { pos.push(inv.point(v)); const n = inv.dir(a.nrm[i]), l = Math.hypot(...n) || 1; nrm.push(n.map((x) => x / l)); uv.push(a.uv[i]); });
      idx.push(...a.idx.map((i) => i + base));
    }
    const floats = (rows) => Buffer.from(new Float32Array(rows.flat()).buffer);
    const wide = pos.length > 65535;
    data.set(p.prim.attributes.POSITION, { buf: floats(pos), count: pos.length, min: [0, 1, 2].map((k) => Math.min(...pos.map((v) => Math.fround(v[k])))), max: [0, 1, 2].map((k) => Math.max(...pos.map((v) => Math.fround(v[k])))) });
    data.set(p.prim.attributes.NORMAL, { buf: floats(nrm), count: nrm.length });
    data.set(p.prim.attributes.TEXCOORD_0, { buf: floats(uv), count: uv.length });
    const { JOINTS_0: ja, WEIGHTS_0: wa } = p.prim.attributes;
    if (ja !== undefined) {
      const J0 = readAccessor(glb, ja).data, W0 = readAccessor(glb, wa).data, n0 = J0.length / 4;
      const wmax = json.accessors[wa].normalized ? { 5121: 255, 5123: 65535 }[json.accessors[wa].componentType] : 1;
      const J = new Uint16Array(pos.length * 4), W = new Float32Array(pos.length * 4);
      pos.forEach((v, i) => {
        let best = 0, bd = Infinity;
        for (let o = 0; o < n0; o++) { const d = (p.local[o][0] - v[0]) ** 2 + (p.local[o][1] - v[1]) ** 2 + (p.local[o][2] - v[2]) ** 2; if (d < bd) { bd = d; best = o; } }
        for (let k = 0; k < 4; k++) { J[i * 4 + k] = J0[best * 4 + k]; W[i * 4 + k] = W0[best * 4 + k] / wmax; }
      });
      data.set(ja, { buf: Buffer.from(J.buffer), count: pos.length, componentType: 5123 });
      data.set(wa, { buf: Buffer.from(W.buffer), count: pos.length, componentType: 5126, plain: true });
    }
    data.set(p.prim.indices, { buf: Buffer.from((wide ? new Uint32Array(idx) : new Uint16Array(idx)).buffer), count: idx.length, componentType: wide ? 5125 : 5123 });
  }
  const chunks = [], views = [];
  let offset = 0;
  json.accessors.forEach((acc, i) => {
    const old = json.bufferViews[acc.bufferView], d = data.get(i);
    const buf = d ? d.buf : Buffer.from(glb.bin.subarray((old.byteOffset ?? 0) + (acc.byteOffset ?? 0), (old.byteOffset ?? 0) + (acc.byteOffset ?? 0) + old.byteLength - (acc.byteOffset ?? 0)));
    if (d) { acc.count = d.count; delete acc.min; delete acc.max; if (d.min) { acc.min = d.min; acc.max = d.max; } if (d.componentType) acc.componentType = d.componentType; if (d.plain) delete acc.normalized; }
    delete acc.byteOffset;
    acc.bufferView = views.length;
    views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, ...(old.byteStride ? { byteStride: old.byteStride } : {}), ...(old.target ? { target: old.target } : {}) });
    const pad = (4 - (buf.length % 4)) % 4;
    chunks.push(buf, Buffer.alloc(pad)); offset += buf.length + pad;
  });
  json.bufferViews = views;
  const bin = Buffer.concat(chunks);
  json.buffers = [{ byteLength: bin.length }];
  json.asset.extras = { ...json.asset.extras, hardware: slots };
  writeGlb(workfile(id), json, bin, writeFileSync);
}

export const fitted = () => readdirSync(`${ROOT}kits/workfiles`, { recursive: true }).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4)).filter((id) => readGlb(workfile(id)).json.asset.extras?.hardware?.length);

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), swap = args.find((a) => a.startsWith('--swap='))?.slice(7).split('='), ids = args.filter((a) => !a.startsWith('--'));
  if (!ids.length || args.some((a) => a.startsWith('--') && !a.startsWith('--swap='))) {
    console.error('usage: node tools/hardware/fit.mjs [--swap=<piece>=<piece>] <kit/model ... | all>');
    process.exit(1);
  }
  for (const id of ids.includes('all') ? fitted() : ids) {
    const slots = readGlb(workfile(id)).json.asset.extras?.hardware ?? [];
    if (!slots.length) continue;
    if (swap) { if (!slots.some((x) => x.piece === swap[0])) continue; for (const x of slots) if (x.piece === swap[0]) x.piece = swap[1]; }
    fit(id, slots);
    console.log(id, slots.map((x) => x.piece).join(' '));
  }
}
