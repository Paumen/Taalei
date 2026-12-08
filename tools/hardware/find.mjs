#!/usr/bin/env node
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { load, shells, workfile, ROOT } from './mesh.mjs';

const SLOTS = `${ROOT}tools/hardware/slots.json`;
const WOOD = new Set(['0,0', '1,0', '2,0', '3,0', '8,0', '12,3', '14,3', '14,2']);
const GOLD = new Set(['6,0']);
const DIRS = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0]];
const round = (v) => v.map((x) => +x.toFixed(4));

export function detect(id, kind = '') {
  const { prims } = load(workfile(id));
  const m = { pos: [], uv: [], idx: [] };
  for (const p of prims) { const base = m.pos.length; m.pos.push(...p.pos); m.uv.push(...p.uv); m.idx.push(...p.idx.map((i) => i + base)); }
  const all = shells(m);
  const lo = [0, 1, 2].map((k) => Math.min(...all.map((o) => o.lo[k]))), hi = [0, 1, 2].map((k) => Math.max(...all.map((o) => o.hi[k])));
  const longest = Math.max(...hi.map((h, k) => h - lo[k]));
  const dims = (o) => o.hi.map((h, k) => h - o.lo[k]).sort((a, b) => a - b);
  const small = all.filter((o) => { const d = dims(o); return d[2] >= 0.012 && d[0] >= 0.006 && d[1] < 0.09 && d[2] < Math.min(0.9, 0.6 * longest); });
  const par = small.map((_, i) => i), root = (i) => (par[i] === i ? i : (par[i] = root(par[i])));
  for (let a = 0; a < small.length; a++) for (let b = a + 1; b < small.length; b++) if (small[a].cell.join() === small[b].cell.join() && [0, 1, 2].every((k) => small[a].lo[k] <= small[b].hi[k] + 0.002 && small[b].lo[k] <= small[a].hi[k] + 0.002)) par[root(a)] = root(b);
  const sets = new Map();
  small.forEach((o, i) => sets.set(root(i), [...(sets.get(root(i)) || []), o]));
  const owner = new Int32Array(m.pos.length).fill(-1);
  const groups = [...sets.values()].map((g, gi) => { for (const o of g) for (const v of o.verts) owner[v] = gi; return { shells: g, lo: [0, 1, 2].map((k) => Math.min(...g.map((o) => o.lo[k]))), hi: [0, 1, 2].map((k) => Math.max(...g.map((o) => o.hi[k]))) }; });
  const hits = (gi, from, d) => {
    const ax = d[0] ? 0 : 2, [u, v] = ax === 0 ? [1, 2] : [0, 1], out = [];
    for (let t = 0; t < m.idx.length; t += 3) {
      if (owner[m.idx[t]] === gi) continue;
      const [a, b, c] = [0, 1, 2].map((j) => m.pos[m.idx[t + j]]);
      const den = (b[u] - a[u]) * (c[v] - a[v]) - (b[v] - a[v]) * (c[u] - a[u]);
      if (Math.abs(den) < 1e-12) continue;
      const w = [[b, c], [c, a], [a, b]].map(([p, q]) => ((p[u] - from[u]) * (q[v] - from[v]) - (p[v] - from[v]) * (q[u] - from[u])) / den);
      if (w.some((x) => x < 0)) continue;
      out.push((w[0] * a[ax] + w[1] * b[ax] + w[2] * c[ax] - from[ax]) * d[ax]);
    }
    return out;
  };
  const door = /door|gate/.test(kind), dial = /oven|stove|microwave|audio|vending/.test(kind);
  const found = groups.map((g, gi) => {
    const c = g.lo.map((l, k) => (l + g.hi[k]) / 2), s = g.hi.map((h, k) => h - g.lo[k]);
    const verts = g.shells.flatMap((o) => o.verts), res = { verts, lo: g.lo, hi: g.hi };
    if (Math.max(...s) > 0.9 || [...s].sort((a, b) => a - b)[1] > 0.1) return { ...res, skip: 'big' };
    if (g.lo[1] < lo[1] + 0.02 || g.hi[1] > hi[1] - 0.002) return { ...res, skip: 'foot or top' };
    let best = null;
    for (const d of DIRS) {
      const ax = d[0] ? 0 : 2, side = ax === 0 ? 2 : 0, hd = s[ax] / 2;
      let surface = -Infinity, blocked = false;
      for (const [fu, fv] of [[0, 0], [0.35, 0], [-0.35, 0], [0, 0.35], [0, -0.35]]) {
        const from = [...c]; from[side] += fu * s[side]; from[1] += fv * s[1];
        const h = hits(gi, from, d);
        if (h.some((t) => t > hd + 0.002)) blocked = true;
        const back = h.filter((t) => t <= hd - 0.008 && t >= -hd - 0.06);
        if (back.length) surface = Math.max(surface, ...back);
      }
      if (blocked || surface === -Infinity) continue;
      if (!best || s[ax] < best.depth) best = { d, ax, side, surface, depth: s[ax] };
    }
    if (!best) return { ...res, skip: 'not on a side' };
    const { d, ax, side } = best;
    const front = (o) => (d[ax] > 0 ? o.hi[ax] : -o.lo[ax]), thin = (o) => o.hi[ax] - o.lo[ax];
    const flat = (o) => thin(o) < 0.008 && Math.min(o.hi[side] - o.lo[side], o.hi[1] - o.lo[1]) > 2.5 * thin(o);
    const plates = g.shells.filter(flat), parts = g.shells.filter((o) => !flat(o));
    const plateOnly = !parts.length, top = plates.length ? Math.max(...plates.map(front)) : null;
    const pl = [0, 1, 2].map((k) => Math.min(...(plateOnly ? plates : parts).map((o) => o.lo[k]))), ph = [0, 1, 2].map((k) => Math.max(...(plateOnly ? plates : parts).map((o) => o.hi[k])));
    const pc = pl.map((l, k) => (l + ph[k]) / 2), ps = ph.map((v, k) => v - pl[k]);
    const w = ps[side], h = ps[1], long = Math.max(w, h), short = Math.min(w, h);
    const at = [...pc]; at[ax] = top !== null ? d[ax] * top : c[ax] + d[ax] * best.surface;
    const far = (plateOnly ? plates : parts).reduce((a, o) => (front(o) > front(a) ? o : a));
    const key = far.cell.join(), material = GOLD.has(key) ? 'gold' : WOOD.has(key) ? 'wood' : 'steel';
    const up = [0, 1, 0], across = [d[2], 0, -d[0]];
    const slot = { at: round(at), out: d, ...(plateOnly ? {} : { box: [round(pl), round(ph)] }) };
    if (plateOnly && !door) return { ...res, skip: 'plate' };
    const rel = (pc[1] - lo[1]) / (hi[1] - lo[1]), bar = long >= 1.8 * short && long >= 0.075;
    if (/sink/.test(kind) && rel > 0.8) return { ...res, skip: 'tap' };
    if (dial && !(bar && long >= 0.15)) return { ...res, skip: 'dial' };
    if (bar && short > 0.055) return { ...res, skip: 'panel' };
    if (door && !(h >= 0.25 && h > 2.5 * w)) {
      if (long > 0.2 || rel < 0.3 || rel > 0.65) return { ...res, skip: 'not a door handle' };
      const mid = (lo[side] + hi[side]) / 2, away = Math.sign(pc[side] - mid) || 1, grip = /double/.test(kind) ? away : -away;
      if (w > 1.6 * h) slot.at[side] = +(away > 0 === !/double/.test(kind) ? ph[side] - h / 2 : pl[side] + h / 2).toFixed(4);
      return { ...res, cell: key, door: true, volume: plateOnly ? 0 : ps[0] * ps[1] * ps[2], slot: { piece: `${material}-door`, ...slot, right: across, ...(-across[side] * grip < 0 ? { mirror: true } : {}) } };
    }
    if (bar) return { ...res, cell: key, slot: { piece: `${material}-handle`, ...slot, right: h > w ? up : across } };
    if (long > 0.09) return { ...res, skip: 'panel' };
    if (/obj-device/.test(kind) || ps[ax] < 0.5 * long) return { ...res, skip: 'button' };
    return { ...res, cell: key, slot: { piece: `${material}-knob`, ...slot, right: across } };
  });
  for (const d of DIRS) {
    const levers = found.filter((g) => g.slot && g.door && g.slot.out === d).sort((a, b) => b.volume - a.volume);
    for (const g of levers.slice(/double/.test(kind) ? 2 : 1)) { delete g.slot; g.skip = 'not a door handle'; }
  }
  const near = (a, b) => [0, 1, 2].every((k) => a.lo[k] <= b.hi[k] + 0.01 && b.lo[k] <= a.hi[k] + 0.01);
  for (const g of found.filter((x) => x.slot?.box && x.door)) {
    for (const o of found) {
      if (o.slot || !['not a door handle', 'not on a side'].includes(o.skip) || !near(g, o)) continue;
      g.slot.box = [g.slot.box[0].map((v, k) => Math.min(v, round(o.lo)[k])), g.slot.box[1].map((v, k) => Math.max(v, round(o.hi)[k]))];
    }
  }
  return found;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const catalog = JSON.parse(readFileSync(`${ROOT}catalog/build/catalog.json`, 'utf8')).models;
  const kinds = new Map(catalog.map((x) => [`${x.kit}/${x.name}`, x.kind]));
  const slots = existsSync(SLOTS) ? JSON.parse(readFileSync(SLOTS, 'utf8')) : {};
  const force = process.argv.includes('--force');
  for (const id of process.argv.slice(2).filter((a) => !a.startsWith('--'))) {
    if (slots[id] && !force) continue;
    slots[id] = detect(id, kinds.get(id)).filter((g) => g.slot).map((g) => g.slot);
    console.log(id, slots[id].map((s) => s.piece).join(' ') || 'none');
  }
  writeFileSync(SLOTS, `{\n${Object.keys(slots).sort().map((id) => `${JSON.stringify(id)}: [\n${slots[id].map((s) => `  ${JSON.stringify(s)}`).join(',\n')}\n]`).join(',\n')}\n}\n`);
}
