import { existsSync } from 'node:fs';
import { VARS } from './report.mjs';
import { cross, dot, len, sub } from '../catalog/tools/glb.mjs';
import { fitted, placed } from '../tools/hardware/fit.mjs';
import { load, workfile } from '../tools/hardware/mesh.mjs';

const HELP = `hardware.mjs [kit/model ...]

Checks that every fitted knob, handle, dial, lever, bar, ring and button still
has the shape of its piece in kits/workfiles/taalei-kit, at the spot listed in
the model's own file (asset extras hardware). A piece with scale in its own
extras is fitted at that share of its catalogue size. Values in hardware in
lint/variables.json: a point within tolerance counts as the same, hidden is the
share of a piece that may be trimmed away where it is out of sight, and extra
the share other geometry may take up around it, flush or lower left out.

  off the piece   the piece is moved, resized or reshaped on the model
  old shape       the model holds geometry the piece no longer has

After changing a piece, run node tools/hardware/fit.mjs [kit/model] and look at
the result. After scaling a model, set at and box of its hardware first.`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const { tolerance, hidden, extra, flush } = VARS.hardware;
const only = process.argv.slice(2);
const area = ([a, b, c]) => len(cross(sub(b, a), sub(c, a))) / 2;
const middle = (t) => [0, 1, 2].map((k) => (t[0][k] + t[1][k] + t[2][k]) / 3);
const cellOf = ([u, v]) => `${Math.floor(u * 16)},${Math.floor(v * 4)}`;

const triangles = ({ pos, uv, idx }) => Array.from({ length: idx.length / 3 }, (_, t) => {
  const ids = idx.slice(3 * t, 3 * t + 3), pts = ids.map((i) => pos[i]);
  return {
    pts,
    lo: [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))),
    hi: [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))),
    cell: cellOf([0, 1].map((k) => ids.reduce((s, i) => s + uv[i][k], 0) / 3)),
  };
});

function distance(p, [a, b, c]) {
  const n = cross(sub(b, a), sub(c, a)), nn = dot(n, n);
  const edges = [[a, b], [b, c], [c, a]];
  if (nn > 1e-20 && edges.every(([q, r]) => dot(cross(sub(r, q), sub(p, q)), n) >= 0)) return Math.abs(dot(sub(p, a), n)) / Math.sqrt(nn);
  return Math.min(...edges.map(([q, r]) => {
    const e = sub(r, q), t = Math.max(0, Math.min(1, dot(sub(p, q), e) / (dot(e, e) || 1)));
    return len(sub(p, q.map((x, k) => x + t * e[k])));
  }));
}

const touches = (p, tri) => p.every((x, k) => x > tri.lo[k] - tolerance && x < tri.hi[k] + tolerance) && distance(p, tri.pts) <= tolerance;
const lies = ({ pts }, on) => [...pts, middle(pts)].every((p) => on.some((tri) => touches(p, tri)));

function check(slot, model) {
  if (!existsSync(workfile(`taalei-kit/${slot.piece}`))) return ['no such piece'];
  const piece = triangles(placed(slot));
  const lo = [0, 1, 2].map((k) => Math.min(...piece.map((t) => t.lo[k])) - tolerance);
  const hi = [0, 1, 2].map((k) => Math.max(...piece.map((t) => t.hi[k])) + tolerance);
  const near = model.filter((t) => t.lo.every((x, k) => x < hi[k]) && t.hi.every((x, k) => x > lo[k]));
  const share = (tris) => tris.reduce((s, t) => s + area(t.pts), 0) / piece.reduce((s, t) => s + area(t.pts), 0);
  const off = share(piece.filter((t) => !lies(t, near)));
  if (off > hidden) return [`${Math.round(100 * off)}% off the piece`];
  const cells = new Set(piece.map((t) => t.cell));
  const old = share(near.filter((t) => cells.has(t.cell)
    && t.lo.every((x, k) => x > lo[k]) && t.hi.every((x, k) => x < hi[k])
    && t.pts.some((p) => dot(sub(p, slot.at), slot.out) > flush)
    && !lies(t, piece)));
  return old > extra ? [`old shape on ${Math.round(100 * old)}% of the piece`] : [];
}

const ids = fitted().filter((id) => !only.length || only.includes(id));
let checked = 0, errors = 0;
for (const id of ids) {
  const { glb, prims } = load(workfile(id));
  const slots = glb.json.asset.extras.hardware.filter((s) => !s.bare);
  if (!slots.length) continue;
  const model = prims.flatMap(triangles);
  for (const slot of slots) {
    checked++;
    for (const text of check(slot, model)) {
      errors++;
      console.log(`error  ${id}  ${slot.piece} at ${slot.at.join(', ')}  ${text}`);
    }
  }
}
console.log(`\n${checked} pieces checked on ${ids.length} models, ${errors} errors`);
process.exitCode = errors ? 1 : 0;
