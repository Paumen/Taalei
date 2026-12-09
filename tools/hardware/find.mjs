#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { readGlb } from '../../catalog/tools/glb.mjs';
import { load, shells, workfile, ROOT } from './mesh.mjs';
import { fit, footprint } from './fit.mjs';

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
  for (let a = 0; a < small.length; a++) for (let b = a + 1; b < small.length; b++) if (small[a].cell.join() === small[b].cell.join() && [0, 1, 2].every((k) => { const t = [small[a], small[b]].some((o) => { const z = o.hi.map((h, j) => h - o.lo[j]); return z[k] >= 1.5 * Math.max(...z.filter((_, j) => j !== k)); }) ? 0.012 : 0.002; return small[a].lo[k] <= small[b].hi[k] + t && small[b].lo[k] <= small[a].hi[k] + t; })) par[root(a)] = root(b);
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
    const verts = g.shells.flatMap((o) => o.verts), res = { verts, lo: g.lo, hi: g.hi, tone: g.shells[0].cell.join() };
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
      const gap = Math.abs(surface + hd);
      if (!best || gap < best.gap - 0.002 || (gap < best.gap + 0.002 && s[ax] < best.depth)) best = { d, ax, side, surface, depth: s[ax], gap };
    }
    if (!best) return { ...res, skip: 'not on a side' };
    const { d, ax, side } = best;
    if ([0, 2].some((k) => k !== ax && (hi[k] - g.hi[k] < 0.004 || g.lo[k] - lo[k] < 0.004))) return { ...res, skip: 'hinge' };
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
    const rel = (pc[1] - lo[1]) / (hi[1] - lo[1]), bar = long >= 1.5 * short && long >= 0.03;
    if (/sink/.test(kind) && rel > 0.8) return { ...res, skip: 'tap' };
    if (dial && !bar) return { ...res, skip: 'dial' };
    if (door && !(h >= 0.25 && h > 2.5 * w)) {
      if (long > 0.2 || rel < 0.2 || rel > 0.7) return { ...res, skip: 'not a door handle' };
      const mid = (lo[side] + hi[side]) / 2, away = Math.sign(pc[side] - mid) || 1, grip = /double/.test(kind) ? away : -away;
      if (w > 1.6 * h) slot.at[side] = +(away > 0 === !/double/.test(kind) ? ph[side] - h / 2 : pl[side] + h / 2).toFixed(4);
      return { ...res, cell: key, door: true, volume: plateOnly ? 0 : ps[0] * ps[1] * ps[2], slot: { piece: `${material}-lever`, ...slot, right: across, ...(-across[side] * grip < 0 ? { mirror: true } : {}) } };
    }
    if (bar && short > 0.055) return { ...res, skip: 'panel' };
    if (bar && /fridge|freezer/.test(kind) && w > h && ps[ax] >= 0.045 && long < 0.16) return { ...res, cell: key, slot: { piece: 'steel-lever', ...slot, right: across, ...(-across[side] * Math.sign((lo[side] + hi[side]) / 2 - pc[side]) < 0 ? { mirror: true } : {}) } };
    if (bar) return { ...res, cell: key, slot: { piece: long >= 0.2 || (/oven|stove|barbecue|grill/.test(kind) && w > h && long >= 0.15) ? 'steel-bar' : `${material}-handle`, ...slot, right: h > w ? up : across } };
    if (long > 0.09) return { ...res, skip: 'panel' };
    if (/obj-device/.test(kind) || ps[ax] < 0.5 * long) return { ...res, skip: 'button', cell: key, as: { piece: `${material}-knob`, ...slot, box: [round(g.lo.map((v) => v - 0.015)), round(g.hi.map((v) => v + 0.015))], right: across } };
    return { ...res, cell: key, slot: { piece: `${material}-knob`, ...slot, right: across } };
  });
  for (const d of DIRS) {
    const levers = found.filter((g) => g.slot && g.door && g.slot.out === d).sort((a, b) => b.volume - a.volume);
    for (const g of levers.slice(/double/.test(kind) ? 2 : 1)) { delete g.slot; g.skip = 'not a door handle'; }
  }
  for (const o of found.filter((x) => x.skip === 'not on a side')) {
    const s = o.hi.map((h, k) => h - o.lo[k]);
    const twin = found.find((g) => g.slot?.box && !g.door && g.tone === o.tone && [0, 1, 2].every((k) => Math.abs(g.hi[k] - g.lo[k] - s[k]) < 0.004) && Math.hypot(...[0, 1, 2].map((k) => g.lo[k] - o.lo[k])) < 0.1);
    if (!twin) continue;
    const shift = [0, 1, 2].map((k) => o.lo[k] - twin.lo[k]);
    Object.assign(o, { skip: undefined, cell: twin.cell, slot: { ...twin.slot, at: round(twin.slot.at.map((v, k) => v + shift[k])), box: twin.slot.box.map((b) => round(b.map((v, k) => v + shift[k]))) } });
  }
  const near = (a, b) => [0, 1, 2].every((k) => a.lo[k] <= b.hi[k] + 0.01 && b.lo[k] <= a.hi[k] + 0.01);
  for (const g of found.filter((x) => x.slot?.box && x.door)) {
    for (const o of found) {
      if (o.slot || !['not a door handle', 'not on a side'].includes(o.skip) || !near(g, o)) continue;
      g.slot.box = [g.slot.box[0].map((v, k) => Math.min(v, round(o.lo)[k])), g.slot.box[1].map((v, k) => Math.max(v, round(o.hi)[k]))];
    }
  }
  if (!door && !/corner/.test(id) && found.some((g) => g.slot?.out[2] === 1)) for (const g of found) if (g.slot && g.slot.out[0]) { delete g.slot; g.skip = 'side'; }
  for (const g of found) {
    if (!g.slot?.box) continue;
    for (const o of all) {
      const z = o.hi.map((h, k) => h - o.lo[k]);
      if (Math.max(...z) > 0.12 || o.cell.join() !== g.cell || ![0, 1, 2].every((k) => o.lo[k] <= g.slot.box[1][k] + 0.002 && g.slot.box[0][k] <= o.hi[k] + 0.002)) continue;
      g.slot.box = [g.slot.box[0].map((v, k) => Math.min(v, round(o.lo)[k])), g.slot.box[1].map((v, k) => Math.max(v, round(o.hi)[k]))];
    }
  }
  return found;
}

export function space(slots) {
  const knobs = slots.filter((x) => /knob/.test(x.piece));
  for (let pass = 0; pass < 12; pass++) for (const a of knobs) for (const b of knobs) {
    if (a === b) continue;
    const d = [0, 1, 2].map((k) => b.at[k] + 0.03 * b.out[k] - a.at[k] - 0.03 * a.out[k]), gap = Math.hypot(...d), need = 0.076;
    if (gap >= need || gap === 0 || Math.abs(d[1]) > 0.01) continue;
    for (const [g, sign] of [[a, -1], [b, 1]]) {
      const p = d.map((v) => (sign * v * (need - gap)) / 2 / gap), along = p[0] * g.out[0] + p[2] * g.out[2];
      g.at = g.at.map((v, k) => +(v + p[k] - along * g.out[k]).toFixed(4));
    }
  }
}

export function settle(id, slots) {
  const { prims } = load(workfile(id));
  const m = { pos: [], uv: [], idx: [] };
  for (const p of prims) { const base = m.pos.length; m.pos.push(...p.pos); m.uv.push(...p.uv); m.idx.push(...p.idx.map((i) => i + base)); }
  const inBox = (q, b, pad = 0) => [0, 1, 2].every((k) => q[k] >= b[0][k] - pad && q[k] <= b[1][k] + pad);
  const gone = new Set();
  for (const o of shells(m)) if (slots.some((x) => x.box && inBox(o.lo, x.box, 0.001) && inBox(o.hi, x.box, 0.001))) for (const v of o.verts) gone.add(v);
  const cell = (i) => [Math.min(15, Math.floor(m.uv[i][0] * 16)), Math.min(3, Math.floor(m.uv[i][1] * 4))].join();
  for (const slot of slots) {
    const out = slot.out, ax = out[0] ? 0 : 2, [u, w] = ax === 0 ? [1, 2] : [0, 1], d0 = slot.at[ax] * out[ax];
    const probe = (q) => {
      let best = null;
      for (let t = 0; t < m.idx.length; t += 3) {
        if (gone.has(m.idx[t])) continue;
        const [a, b, c] = [0, 1, 2].map((j) => m.pos[m.idx[t + j]]);
        const den = (b[u] - a[u]) * (c[w] - a[w]) - (b[w] - a[w]) * (c[u] - a[u]);
        if (Math.abs(den) < 1e-12) continue;
        const k = [[b, c], [c, a], [a, b]].map(([p, r]) => ((p[u] - q[u]) * (r[w] - q[w]) - (p[w] - q[w]) * (r[u] - q[u])) / den);
        if (k.some((x) => x < -1e-6)) continue;
        const depth = (k[0] * a[ax] + k[1] * b[ax] + k[2] * c[ax]) * out[ax];
        if (depth > d0 + 0.05) continue;
        if (!best || depth > best.depth) best = { depth, cell: cell(m.idx[t]) };
      }
      return best;
    };
    const dirs = [[out[2], 0, -out[0]], [0, 1, 0]];
    const boxes = slots.filter((x) => x.box).map((x) => x.box);
    const others = slots.filter((x) => x !== slot).map((x) => { const f = footprint(x); return [[0, 1, 2].map((k) => Math.min(...f.map((v) => v[k]))), [0, 1, 2].map((k) => Math.max(...f.map((v) => v[k])))]; });
    const walk = (dir, sign) => {
      let base = null;
      for (let t = 0.003; t < 0.4; t += 0.003) {
        const q = slot.at.map((v, k) => v + sign * dir[k] * t);
        if (others.some((b) => inBox(q.map((v, k) => (k === ax ? (b[0][k] + b[1][k]) / 2 : v)), b, 0.012))) return [t, false];
        if (boxes.some((b) => inBox(q.map((v, k) => (k === ax ? (b[0][k] + b[1][k]) / 2 : v)), b, 0.002))) continue;
        const h = probe(q);
        if (!h || Math.abs(h.depth - d0) > 0.003) return [t, !h || Math.abs(h.depth - d0) > 0.015];
        base ??= h.cell;
        if (h.cell !== base) return [t, false];
      }
      return [0.4, false];
    };
    const ends = dirs.map((dir) => [walk(dir, -1), walk(dir, 1)]);
    const room = ends.map(([l, r]) => [-l[0] + 0.006, r[0] - 0.006]);
    const span = (x) => { const fp = footprint(x); return dirs.map((dir) => { const rel = fp.map((p) => [0, 1, 2].reduce((a, k) => a + (p[k] - x.at[k]) * dir[k], 0)); return [Math.min(...rel), Math.max(...rel)]; }); };
    const fits = (sp) => sp.every(([lo, hi], i) => hi - lo <= room[i][1] - room[i][0]);
    if (/knob$/.test(slot.piece) && !fits(span(slot))) slot.piece += '-small';
    const shift = span(slot).map(([lo, hi], i) => {
      const [a, b] = room[i], [l, r] = ends[i], s = hi - lo <= b - a ? (lo < a ? a - lo : hi > b ? b - hi : 0) : r[1] && !l[1] && hi > b ? b - hi : l[1] && !r[1] && lo < a ? a - lo : 0;
      return Math.abs(s) > 0.06 ? 0 : s;
    });
    slot.at = slot.at.map((v, k) => +(v + shift[0] * dirs[0][k] + shift[1] * dirs[1][k]).toFixed(4));
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const kinds = new Map(JSON.parse(readFileSync(`${ROOT}catalog/build/catalog.json`, 'utf8')).models.map((x) => [`${x.kit}/${x.name}`, x.kind]));
  const over = JSON.parse(readFileSync(`${ROOT}tools/hardware/overrides.json`, 'utf8'));
  const force = process.argv.includes('--force'), dry = process.argv.includes('--dry');
  for (const id of process.argv.slice(2).filter((a) => !a.startsWith('--'))) {
    if (readGlb(workfile(id)).json.asset.extras?.hardware?.length && !force) continue;
    const o = over[id] ?? {};
    if (o.none) { console.log(id, 'none'); continue; }
    const slots = o.slots ? o.slots.map((x) => ({ right: [x.out[2], 0, -x.out[0]], ...x, at: [...x.at] })) : detect(id, kinds.get(id)).map((g) => g.slot ?? (o.buttons && g.skip === 'button' ? { ...g.as, piece: o.buttons } : null)).filter(Boolean).filter((x, i) => !o.drop?.includes(i) && (!o.keep || o.keep.includes(x.piece)));
    for (const [i, axis] of Object.entries(o.split ?? {})) {
      const x = slots[i], k = axis === 'y' ? 1 : x.out[0] ? 2 : 0, mid = (x.box[0][k] + x.box[1][k]) / 2;
      const half = (lo, hi) => { const box = [x.box[0].map((v, j) => (j === k ? lo : v)), x.box[1].map((v, j) => (j === k ? hi : v))]; return { ...x, piece: x.piece.replace('bar', 'handle'), box, at: x.at.map((v, j) => (j === k ? +((lo + hi) / 2).toFixed(4) : v)) }; };
      slots.splice(i, 1, { ...half(x.box[0][k], mid), box: x.box }, half(mid, x.box[1][k]));
    }
    for (const x of slots.filter((x) => /door|gate/.test(kinds.get(id)) && /lever/.test(x.piece) && x.box)) {
      const k = x.out.findIndex((v) => v), dir = x.out[k], behind = dir > 0 ? x.box[0][k] : x.box[1][k];
      if (((x.at[k] - behind) * dir < 0.05 && !o.both) || slots.some((y) => y.out[k] === -dir)) continue;
      const lift = Math.max(0.005, ((dir > 0 ? x.box[1][k] : x.box[0][k]) - x.at[k]) * dir);
      x.through = true;
      slots.push({ ...x, out: x.out.map((v) => (v ? -v : 0)), right: x.right.map((v) => (v ? -v : 0)), at: x.at.map((v, j) => (j === k ? +(behind + dir * lift).toFixed(4) : v)), mirror: !x.mirror || undefined });
    }
    for (const x of slots) x.piece = o.piece?.[x.piece] ?? o.piece?.all ?? x.piece;
    for (const i of o.bare ?? []) slots[i].bare = true;
    for (const x of slots) if (/ring|bar/.test(x.piece)) delete x.mirror;
    if (o.out) for (const x of slots) x.out = o.out;
    space(slots);
    for (const x of slots) if (/lever/.test(x.piece) && x.right[1]) { x.right = [x.out[2], 0, -x.out[0]]; if (x.at[0] * x.right[0] + x.at[2] * x.right[2] < 0) x.mirror = true; }
    if (o.right) for (const x of slots) { x.right = o.right; delete x.mirror; }
    if (o.flip) for (const x of slots) x.mirror = !x.mirror || undefined;
    settle(id, slots);
    if (o.full) for (const x of slots) x.piece = x.piece.replace('-small', '');
    if (o.shift) for (const x of slots) x.at = x.at.map((v, k) => +(v + o.shift[k]).toFixed(4));
    console.log(id, slots.map((x) => x.piece).join(' ') || 'none');
    if (slots.length && !dry) fit(id, slots);
  }
}
