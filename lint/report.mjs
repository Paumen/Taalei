import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, readAccessor, worldMatrices, sub, cross, len } from '../catalog/tools/glb.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const read = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));

export const VARS = read('lint/variables.json');

export const WORKFILES = join(ROOT, VARS.golden.workfiles);

export function wordsOrHelp(help) {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log(help);
    process.exit(0);
  }
  return args;
}

function pick(models, ids) {
  if (!ids.length) return models;
  const known = new Set(models.map((m) => m.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length) {
    console.log(`no such model: ${unknown.join(', ')}`);
    process.exit(2);
  }
  return models.filter((m) => ids.includes(m.id));
}

export const modelsOf = (ids = []) => pick(read(VARS.models).models
  .map((m) => ({ ...m, id: `${m.kit}/${m.name}`, tags: m.tags ?? [] })), ids);

export const workfilesOf = (ids = []) => pick(readdirSync(WORKFILES, { withFileTypes: true }).filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(join(WORKFILES, d.name)).filter((f) => f.endsWith('.glb'))
    .map((f) => ({ id: `${d.name}/${f.slice(0, -4)}`, name: f.slice(0, -4) }))), ids);

export const taggedWith = (tag) => new Set(read('catalog/data/tags.json').tags.find((t) => t.id === tag).models);

export const glbOf = (m) => readGlb(join(WORKFILES, `${m.id}.glb`));

export function primitivesOf(glb) {
  const { json } = glb;
  const world = worldMatrices(json);
  return json.nodes.flatMap((node, n) => {
    const w = world[n];
    if (!w || node.mesh === undefined) return [];
    return json.meshes[node.mesh].primitives.filter((p) => (p.mode ?? 4) === 4).map((p) => {
      const data = (name) => (p.attributes[name] === undefined ? null : readAccessor(glb, p.attributes[name]).data);
      const raw = data('POSITION');
      const points = Array.from({ length: raw.length / 3 }, (_, i) => [0, 1, 2]
        .map((a) => w[a] * raw[3 * i] + w[a + 4] * raw[3 * i + 1] + w[a + 8] * raw[3 * i + 2] + w[a + 12]));
      const index = p.indices === undefined ? points.map((_, i) => i) : readAccessor(glb, p.indices).data;
      return {
        world: w,
        textured: Boolean(json.materials?.[p.material]?.pbrMetallicRoughness?.baseColorTexture),
        points,
        uv: data('TEXCOORD_0'),
        normal: data('NORMAL'),
        triangles: Array.from({ length: Math.floor(index.length / 3) }, (_, t) => [index[3 * t], index[3 * t + 1], index[3 * t + 2]]),
      };
    });
  });
}

const { cols, rows } = VARS.golden.atlas;

export function cellOf(uv, corners) {
  const [u, v] = [0, 1].map((k) => corners.reduce((s, i) => s + uv[2 * i + k], 0) / 3);
  return `${Math.floor(u * cols)},${Math.floor(v * rows)}`;
}

export function report(findings, checked, by = (f) => f.id.split('/')[0]) {
  const sorted = [...findings].sort((a, b) => (a.rule ?? '').localeCompare(b.rule ?? '') || a.id.localeCompare(b.id));
  const width = (key) => Math.max(0, ...sorted.map((f) => f[key]?.length ?? 0));
  const columns = ['rule', 'id', 'kind'].map((key) => [key, width(key)]).filter(([, w]) => w);
  const tally = new Map();
  for (const f of sorted) {
    console.log([f.level.padEnd(7), ...columns.map(([key, w]) => (f[key] ?? '').padEnd(w)), f.text].join('  '));
    const row = tally.get(by(f)) ?? { error: 0, warning: 0 };
    row[f.level]++;
    tally.set(by(f), row);
  }
  const wide = Math.max(0, ...[...tally.keys()].map((k) => k.length));
  if (tally.size) console.log('');
  for (const [name, { error, warning }] of [...tally].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`${name.padEnd(wide)}  ${String(error).padStart(4)} errors  ${String(warning).padStart(4)} warnings`);
  }
  const errors = sorted.filter((f) => f.level === 'error').length;
  console.log(`\n${checked}, ${sorted.length - errors} warnings, ${errors} errors`);
  process.exitCode = errors ? 1 : 0;
}

export function facesUp(glb, minUp) {
  const faces = [];
  let floor = Infinity;
  for (const { points, triangles } of primitivesOf(glb)) {
    for (const v of points) floor = Math.min(floor, v[1]);
    for (const corners of triangles) {
      const [a, b, c] = corners.map((i) => points[i]);
      const n = cross(sub(b, a), sub(c, a));
      const size = len(n);
      if (size && n[1] / size > minUp) faces.push({ y: (a[1] + b[1] + c[1]) / 3, area: size / 2 });
    }
  }
  return faces.map(({ y, area }) => ({ y: y - floor, area }));
}
