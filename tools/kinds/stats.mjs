import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAccessor, readGlb } from '../../catalog/tools/glb.mjs';
import { kindChildren, kindIs, kindParent } from '../../catalog/tools/kinds.mjs';
import { primitiveMatrix } from '../edit/mesh-edit.mjs';

const HELP = `stats.mjs <kind> [...] [--skip <kit>[,<kit>]]

What the catalogue models of a kind, and of the kinds under it, look like:

sizes      median and the middle 80% of width, depth, height and longest side,
  without plural, comp, broken, pickup, piece and scale-tagged models
triangles  median and the middle 80%
colours    how many colours a model has; per colour the models that use it, its
  share of their surface, and its gradient: the light and dark end inside one
  model (0 lightest, 1 darkest) and how many run from light at the top to dark
  at the bottom. A colour under 1% of a model does not count.
materials, tags  how many models carry them

A kind with fewer than 8 models also gets its parent, and each kind beside it
on a line of its own. --skip leaves a kit out, such as the one being imported.
Reads catalog/build/catalog.json: run build-catalog.mjs first after changes.`;

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (file) => JSON.parse(readFileSync(resolve(ROOT, file), 'utf8'));
const args = process.argv.slice(2);
const at = args.indexOf('--skip');
const skip = new Set(at < 0 ? [] : (args[at + 1] ?? '').split(','));
const kinds = args.filter((arg, i) => !arg.startsWith('--') && (at < 0 || i !== at + 1));
if (!kinds.length) {
  console.log(HELP);
  process.exit(args.includes('--help') ? 0 : 1);
}

const FEW = 8;
const MIN_SHARE = 0.01;
const TOP_SLOPE = 0.05;
const MATERIALS = read('lint/materials.json');
const NAMES = Object.fromEntries(Object.entries(MATERIALS.bands).filter(([, cell]) => cell).map(([name, cell]) => [cell, name]));
const VARS = read('lint/variables.json');
const TYPES = Object.fromEntries(read('catalog/data/tags.json').tags.map((tag) => [tag.id, tag.type]));
const MODELS = read('catalog/build/catalog.json').models.filter((model) => !skip.has(model.kit));
const NO_SIZE = (tag) => VARS.exemptTags.includes(tag) || tag.startsWith('scale-');

const quantile = (list, q) => [...list].sort((a, b) => a - b)[Math.round((list.length - 1) * q)];
const median = (list) => quantile(list, 0.5);
const n2 = (value) => value.toFixed(2);

function coloursOf(model) {
  const glb = readGlb(resolve(ROOT, 'kits/workfiles', model.kit, `${model.name}.glb`));
  const bands = {};
  let total = 0;
  for (const prim of glb.json.meshes.flatMap((mesh) => mesh.primitives)) {
    const textured = glb.json.materials?.[prim.material]?.pbrMetallicRoughness?.baseColorTexture;
    if (!textured || prim.attributes.TEXCOORD_0 === undefined) continue;
    const pos = readAccessor(glb, prim.attributes.POSITION).data;
    const uv = readAccessor(glb, prim.attributes.TEXCOORD_0).data;
    const accessor = glb.json.accessors[prim.attributes.TEXCOORD_0];
    const unit = accessor.normalized ? { 5121: 255, 5123: 65535 }[accessor.componentType] : 1;
    const index = prim.indices === undefined ? Array.from({ length: pos.length / 3 }, (_, i) => i) : readAccessor(glb, prim.indices).data;
    const m = primitiveMatrix(glb.json, prim);
    const point = (i) => [0, 1, 2].map((r) => m[r] * pos[3 * i] + m[r + 4] * pos[3 * i + 1] + m[r + 8] * pos[3 * i + 2] + m[r + 12]);
    for (let t = 0; t < index.length; t += 3) {
      const corners = [index[t], index[t + 1], index[t + 2]];
      const [a, b, c] = corners.map(point);
      const [u, w] = [b.map((v, k) => v - a[k]), c.map((v, k) => v - a[k])];
      const area = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2;
      const mid = corners.reduce((sum, i) => [sum[0] + uv[2 * i] / unit / 3, sum[1] + uv[2 * i + 1] / unit / 3], [0, 0]);
      const name = NAMES[`${Math.floor(mid[0] * 16)},${Math.floor(mid[1] * 4)}`];
      total += area;
      if (!name || !area) continue;
      const band = (bands[name] ??= { area: 0, spots: [] });
      band.area += area;
      corners.forEach((i, k) => band.spots.push([(uv[2 * i + 1] / unit) * 4 - Math.floor(mid[1] * 4), area / 3, [a, b, c][k][1]]));
    }
  }
  return Object.fromEntries(Object.entries(bands).filter(([, band]) => band.area / total >= MIN_SHARE).map(([name, { area, spots }]) => {
    spots.sort((p, q) => p[0] - q[0]);
    const end = (share) => {
      let sum = 0;
      return spots.find(([, weight]) => (sum += weight) >= share * area)?.[0] ?? spots.at(-1)[0];
    };
    const mean = (k) => spots.reduce((sum, spot) => sum + spot[k] * spot[1], 0) / area;
    const [shade, height] = [mean(0), mean(2)];
    const [both, spread] = spots.reduce(([x, y], [s, weight, h]) => [x + weight * (s - shade) * (h - height), y + weight * (h - height) ** 2], [0, 0]);
    const heights = spots.map((spot) => spot[2]);
    const rise = spread ? (both / spread) * (heights.reduce((x, h) => Math.max(x, h), -Infinity) - heights.reduce((x, h) => Math.min(x, h), Infinity)) : 0;
    return [name, { share: area / total, light: end(0.1), dark: end(0.9), down: rise < -TOP_SLOPE }];
  }));
}

const cache = new Map();
const colours = (model) => {
  const id = `${model.kit}/${model.name}`;
  if (!cache.has(id)) cache.set(id, coloursOf(model));
  return cache.get(id);
};

const under = (kind) => MODELS.filter((model) => kindIs(model.kind, kind));
const sized = (models) => {
  const plain = models.filter((model) => !model.tags.some(NO_SIZE));
  return plain.length ? plain : models;
};

function bandRows(models) {
  const rows = {};
  for (const model of models) for (const [name, band] of Object.entries(colours(model))) (rows[name] ??= []).push(band);
  return Object.entries(rows).sort((a, b) => b[1].length - a[1].length);
}

function full(title, models) {
  const kits = new Set(models.map((model) => model.kit)).size;
  console.log(`\n${title}  ${models.length} models in ${kits} kits`);
  if (!models.length) return;
  const plain = sized(models);
  const line = (name, values, show = n2) => console.log(`  ${name.padEnd(11)} ${show(median(values)).padStart(6)}   ${show(quantile(values, 0.1))} – ${show(quantile(values, 0.9))}`);
  console.log(`  sizes of ${plain.length}: median, middle 80%`);
  ['width', 'depth', 'height'].forEach((name, k) => line(name, plain.map((model) => model.wdh[k])));
  line('longest', plain.map((model) => Math.max(...model.wdh)));
  line('triangles', models.map((model) => model.tris), String);
  line('colours', models.map((model) => Object.keys(colours(model)).length), String);
  console.log('  colour        models   share  light – dark   light at top');
  for (const [name, bands] of bandRows(models)) {
    console.log(`  ${name.padEnd(13)} ${`${bands.length}/${models.length}`.padStart(7)}  ${`${Math.round(median(bands.map((b) => b.share)) * 100)}%`.padStart(4)}   ${n2(median(bands.map((b) => b.light)))} – ${n2(median(bands.map((b) => b.dark)))}    ${bands.filter((b) => b.down).length}/${bands.length}`);
  }
  const count = (wanted) => {
    const found = {};
    for (const model of models) for (const tag of model.tags) if (wanted(TYPES[tag])) found[tag] = (found[tag] ?? 0) + 1;
    return Object.entries(found).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([tag, n]) => `${tag} ${n}`).join(', ') || 'none';
  };
  console.log(`  materials   ${count((type) => type === 'material')}`);
  console.log(`  tags        ${count((type) => ['tag', 'attribute', 'theme', 'tech'].includes(type))}`);
}

function short(kind) {
  const models = under(kind);
  if (!models.length) return;
  const top = bandRows(models).slice(0, 4).map(([name, bands]) => `${name} ${bands.length}`).join(', ');
  console.log(`  ${kind}  ${models.length} models, longest ${n2(median(sized(models).map((model) => Math.max(...model.wdh))))}, ${top}`);
}

for (const kind of kinds) {
  const parent = kindParent(kind);
  const models = under(kind);
  full(kind, models);
  if (models.length >= FEW || !parent) continue;
  full(`parent ${parent}`, under(parent));
  const beside = kindChildren(parent).filter((id) => id !== kind);
  if (beside.length) console.log('\nkinds beside it');
  beside.forEach(short);
}
