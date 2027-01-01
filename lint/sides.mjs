import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { sub, dot, cross, len } from '../catalog/tools/glb.mjs';
import { glbOf, modelsOf, primitivesOf, report, VARS, wordsOrHelp, WORKFILES } from './report.mjs';

const HELP = `sides.mjs [kit/model ...]

Checks G01: a round loop has at most sides.max sides. A loop is a closed ring of
evenly spaced points on one circle. Read from the workfiles. Settings are under
sides in lint/variables.json.`;

const { max: MAX, exemptTags } = VARS.sides;

function circle(a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), n = cross(ab, ac), nn = dot(n, n);
  if (nn < 1e-18) return null;
  const t1 = cross(n, ab).map((v) => v * dot(ac, ac)), t2 = cross(ac, n).map((v) => v * dot(ab, ab));
  const off = [0, 1, 2].map((i) => (t1[i] + t2[i]) / (2 * nn));
  return { c: [a[0] + off[0], a[1] + off[1], a[2] + off[2]], r: len(off), n: n.map((v) => v / Math.sqrt(nn)) };
}

function evenAround(loop, P, C) {
  const e1 = sub(P[loop[0]], C.c), e2 = cross(C.n, e1);
  const ang = loop.map((i) => { const v = sub(P[i], C.c); return Math.atan2(dot(v, e2), dot(v, e1)); });
  const step = (2 * Math.PI) / loop.length;
  for (let i = 0; i < loop.length; i++) {
    let d = ang[(i + 1) % loop.length] - ang[i];
    d = ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    if (d > Math.PI) d = 2 * Math.PI - d;
    if (Math.abs(d - step) > 0.2 * step) return false;
  }
  return true;
}

function mostSides(glb) {
  const id = new Map(), P = [];
  const tris = primitivesOf(glb).flatMap(({ points, triangles }) => {
    const w = points.map((p) => {
      const k = p.map((v) => Math.round(v * 1e5)).join(',');
      if (!id.has(k)) { id.set(k, P.length); P.push(p); }
      return id.get(k);
    });
    return triangles.map((t) => t.map((i) => w[i]));
  });
  const nb = P.map(() => new Set());
  for (const t of tris) for (let i = 0; i < 3; i++) {
    const a = t[i], b = t[(i + 1) % 3];
    if (a !== b) { nb[a].add(b); nb[b].add(a); }
  }
  let most = 0;
  const seen = new Set();
  for (let a = 0; a < P.length; a++) for (const b of nb[a]) {
    if (b < a) continue;
    for (const c of nb[b]) {
      if (c === a) continue;
      const C = circle(P[a], P[b], P[c]);
      if (!C) continue;
      const seg = len(sub(P[b], P[a]));
      if (Math.abs(len(sub(P[c], P[b])) - seg) > 0.05 * seg) continue;
      const tol = Math.max(1e-5, C.r * 0.02);
      const loop = [a, b, c];
      let prev = b, cur = c, closed = false;
      while (loop.length <= 512) {
        let next = -1;
        for (const d of nb[cur]) {
          if (d === prev) continue;
          const v = sub(P[d], C.c);
          if (Math.abs(dot(v, C.n)) > tol || Math.abs(len(v) - C.r) > tol) continue;
          if (Math.abs(len(sub(P[d], P[cur])) - seg) > 0.05 * seg) continue;
          next = d;
          break;
        }
        if (next < 0) break;
        if (next === a) { closed = true; break; }
        if (loop.includes(next)) break;
        loop.push(next);
        prev = cur;
        cur = next;
      }
      if (!closed || loop.length <= Math.max(MAX, most)) continue;
      const k = [...loop].sort((x, y) => x - y).join(',');
      if (seen.has(k)) continue;
      seen.add(k);
      if (evenAround(loop, P, C)) most = loop.length;
    }
  }
  return most;
}

const models = modelsOf(wordsOrHelp(HELP)).filter((m) => !m.tags.some((t) => exemptTags.includes(t)) && existsSync(join(WORKFILES, `${m.id}.glb`)));
const findings = models.flatMap((m) => {
  const sides = mostSides(glbOf(m));
  return sides > MAX ? [{ level: 'warning', id: m.id, kind: m.kind, text: `${sides} sides, max ${MAX}` }] : [];
});
report(findings, `${models.length} checked`);
