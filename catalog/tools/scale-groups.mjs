import { kindName, kindAncestors, kindIs } from './kinds.mjs';
import { buildLimits, buildScales, isExempt, limitsForModel, scaleTagOf } from '../../lint/rules.mjs';
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const round1 = (v) => (v < 0.1 ? Math.max(Math.round(v * 100) / 100, 0.01) : Math.round(v * 20) / 20);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const KIND_LIMITS = JSON.parse(readFileSync(join(ROOT, 'lint', 'kinds.json'), 'utf8'));
const VARS = JSON.parse(readFileSync(join(ROOT, 'lint', 'variables.json'), 'utf8'));

const LIMITS = buildLimits(KIND_LIMITS);
const SCALES = buildScales(KIND_LIMITS);

const NODE = new Map();
const readNodes = (node) => {
  NODE.set(node.id, node);
  for (const child of node.children ?? []) readNodes(child);
};
KIND_LIMITS.kinds.forEach(readNodes);

const ownLongest = (kind) => {
  const node = NODE.get(kind) ?? {};
  const sets = (o) => o && typeof o === 'object' && (o['longest.min'] !== undefined || o['longest.max'] !== undefined);
  const own = sets(node) || Object.values(node.scale ?? {}).some(sets);
  const resolved = LIMITS.get(kind) ?? {};
  const fromKind = (field) => resolved[field] !== undefined && resolved[field].from !== 'defaults';
  return own && !fromKind('high.min') && !fromKind('high.max');
};

const limitsOf = (kind, scale) => {
  const { limits } = limitsForModel({ kind, tags: scale ? [scale] : [] }, LIMITS.get(kind), SCALES);
  const found = Object.entries(limits ?? {}).map(([field, { value }]) => [field, value]);
  return found.length ? Object.fromEntries(found) : undefined;
};

const SCALE_TABS = [
  {
    id: 'obj-gen', name: 'Obj gen', file: 'scale-obj-gen.html',
    branches: ['goods-container-tableware', 'goods-container-cookware', 'build-interior', 'decor', 'goods-food',
      'build-interior-light', 'goods-raw', 'sym', 'gear', 'actor-held-utensil'],
  },
  { id: 'goods-container', name: 'Obj container', file: 'scale-obj-container.html', branches: ['goods-container'] },
  { id: 'infra-vehicle', name: 'Obj transport', file: 'scale-obj-transport.html', branches: ['infra-vehicle', 'gear-instrument-cart'] },
  {
    id: 'obj-equip', name: 'Obj equip', file: 'scale-obj-equip.html',
    branches: ['actor', 'gear-venue-target', 'gear-instrument-siege', 'gear-instrument-workshop',
      'gear-instrument-science-scale', 'actor-held-optic', 'gear-instrument-workshop-chain', 'gear-instrument-workshop-fastener', 'gear-instrument-workshop-hook', 'gear-instrument-workshop-rope', 'build-prefab-mechanism',
      'goods-pocket', 'sweep',
      'gear-instrument-trap'],
  },
  { id: 'str-gen', name: 'Str gen', file: 'scale-str-gen.html', branches: ['build', 'infra', 'gear-machine', 'build-prefab-road', 'build-prefab-path', 'build-prefab-track', 'build-prefab-bridge', 'build-finished-structure-mine', 'build-prefab-pipe', 'build-finished-structure-leisure', 'gear-venue-playground',
    'decor-wall-sign', 'decor-wall-banner', 'decor-standing-monument-plinth', 'decor-standing-monument-totem', 'decor-standing-monument-altar', 'decor-standing-monument-grave', 'decor-standing-monument-fountain',
    'decor-standing-monument-punishment', 'decor-standing-fire-campfire', 'decor-standing-fire-brazier', 'build-interior-fireplace'] },
  { id: 'build-prefab', name: 'Str part', file: 'scale-str-part.html', branches: ['build-prefab'] },
  { id: 'env-living-flora', name: 'Env flora', file: 'scale-env-flora.html', branches: ['env-living-flora', 'env-living-fungi'] },
  { id: 'env-gen', name: 'Env gen', file: 'scale-env-gen.html', branches: ['env'] },
];

const tabOf = (kind) => {
  let best = null;
  let length = -1;
  for (const tab of SCALE_TABS) {
    for (const branch of tab.branches) {
      if (kindIs(kind, branch) && branch.length > length) { best = tab; length = branch.length; }
    }
  }
  if (!best) throw new Error(`kind ${kind} belongs to no scale tab — add a branch in SCALE_TABS`);
  return best;
};

const TOP_VIEW = new Set(['goods-container-tableware-plate', 'build-interior-textile-rug', 'build-interior-textile-mat',
  'build-prefab-floor', 'build-interior', 'env-terrain-remains', 'env-terrain-ground']);

export const byLongest = (kind) => ownLongest(kind) && !TOP_VIEW.has(kind);

const SHORT_RULER = new Set(['env-terrain-rock-pebble', 'env-terrain-remains-deadwood-branch',
  'env-living-flora-plant-flower', 'env-living-flora-plant-grass', 'env-living-fungi', 'goods-container-bottle',
  'goods-container-chest', 'goods-container-bucket', 'goods-food',
  'goods-raw', 'actor-held-weapon-melee-dagger', 'actor-held-weapon-ranged-arrow']);

const SHORT_RULER_BRANCHES = ['goods-pocket-coin', 'goods-pocket-medicine', 'goods-pocket-scroll', 'goods-pocket-tag', 'actor-held-key', 'goods-pocket-book', 'goods-pocket-cosmetic', 'goods-kitchenware', 'actor-held-utensil'];

const SHORT_RULER_HEIGHT = 0.6;

const rulerHeight = (kind) =>
  SHORT_RULER.has(kind) || SHORT_RULER_BRANCHES.some((b) => kindIs(kind, b))
    ? SHORT_RULER_HEIGHT
    : undefined;

const WIDE_ROW = new Set(['infra-vehicle-watercraft-ship', 'infra-vehicle-watercraft-boat', 'build-prefab', 'env-terrain-mountain']);

const SKIP = new Set([
  'ken-pirate/ship-pirate-small', 'ken-pirate/ship-pirate-medium', 'ken-pirate/ship-pirate-large',
  'ken-pirate/ship-ghost', 'ken-pirate/ship-wreck',
  'kay-dun-1/book-open-a', 'kay-dun-1/book-open-b', 'kay-tools/journal-open',
  'quat-rpg/book-1-open', 'quat-rpg/book-2-open',
  'quat-rpg/book-3-open', 'quat-rpg/book-4-open',
]);

const SKIP_RULE = (m) => m.kind === 'goods-container-bottle' && /(^|-)empty$/.test(m.name);

const breadcrumb = (id) => [...kindAncestors(id).reverse(), id].map(kindName).join(' › ');

export function buildScaleGroups(models) {
  const perKind = new Map();
  for (const m of models) {
    if (!m.kind || isExempt(m, VARS) || SKIP.has(m.id)) continue;
    if (SKIP_RULE(m)) continue;
    if (m.tags?.some((t) => VARS.exemptTags.includes(t))) continue;
    const scale = scaleTagOf(m)?.join(' ') ?? '';
    const key = `${m.kind}|${scale}`;
    if (!perKind.has(key)) perKind.set(key, []);
    perKind.get(key).push(m);
  }

  const groups = [];
  for (const [key, items] of perKind) {
    const [kind, scale] = key.split('|');
    if (items.length < 2) continue;
    groups.push({
      slug: scale ? `${kind}-${scale.replace(/ /g, '-')}` : kind,
      name: breadcrumb(kind) + (scale ? ` · ${scale}` : ''),
      category: tabOf(kind).id,
      topView: TOP_VIEW.has(kind) || undefined,
      byLongest: byLongest(kind) || undefined,
      wideRow: WIDE_ROW.has(kind) || undefined,
      rulerHeight: rulerHeight(kind),
      limits: limitsOf(kind, scale),
      items: items.map((m) => ({
        slug: m.kit,
        collection: m.collection,
        model: m.name,
        hash: m.hash,
        wdh: m.wdh.map(round1),
        tags: m.tags?.length ? m.tags : undefined,
        colors: m.colors?.length ? m.colors : undefined,
      })),
    });
  }
  const rank = (id) => SCALE_TABS.findIndex((t) => t.id === id);
  return groups.sort((a, b) =>
    rank(a.category) - rank(b.category)
    || a.items.length - b.items.length
    || a.slug.localeCompare(b.slug));
}
