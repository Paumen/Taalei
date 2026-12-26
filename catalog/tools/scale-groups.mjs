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
    branches: ['container-kitchenware-plate', 'container-kitchenware-bowl', 'container-kitchenware-condiment', 'container-kitchenware-serving', 'container-kitchenware-drinkware', 'container-kitchenware-kettle', 'container-kitchenware-board', 'container-kitchenware-block', 'container-kitchenware-pan', 'container-kitchenware-cookpot', 'building-part-fixture-fireplace', 'building-part-fixture-sink', 'nondurable-nonfood-towelroll', 'householdfurnishing-furniture-seating-bench', 'householdfurnishing-light-lantern', 'householdfurnishing', 'building-part-fixture-counter', 'building-part-fixture-towelrail', 'householdfurnishing-light-wall', 'householdfurnishing-light-ceiling', 'building-part-fixture-cabinet', 'building-part-fixture-toilet', 'building-part-fixture-bath', 'householdfurnishing-furniture-mirror', 'building-part-fixture-shower', 'building-part-fixture-towelrail', 'householdfurnishing-decor', 'infra-monument-statue', 'nondurable',
      'resource', 'resource-material-metal-raw', 'resource-material-metal-ingot', 'resource-material-metal-key', 'specials-symbol', 'specials-shared', 'device-mechanical-instrument-musical', 'handheldtool-utensil', 'device-mechanical-instrument'],
  },
  { id: 'container', name: 'Obj container', file: 'scale-obj-container.html', branches: ['container'] },
  { id: 'infra-vehicle', name: 'Obj transport', file: 'scale-obj-transport.html', branches: ['infra-vehicle'] },
  {
    id: 'obj-equip', name: 'Obj equip', file: 'scale-obj-equip.html',
    branches: ['actor', 'handheldtool', 'sweep-target', 'device-mechanical-forge',
      'device-mechanical-instrument-measuring-scale', 'device-mechanical-instrument-measuring-optic', 'resource-material-metal', 'resource-material-lever', 'resource-material-electrical', 'resource-material-wheel', 'resource-material-fastener', 'resource-material-tap', 'resource-material-beam', 'resource-material-metal-bar', 'resource-material-textile-rope', 'resource-material-textile-cloth',
      'resource-currency', 'householdfurnishing-writing', 'nondurable-nonfood-care', 'nondurable-nonfood-fire', 'portable',
      'device-mechanical-contraption-trap', 'device', 'sports'],
  },
  { id: 'str-gen', name: 'Str gen', file: 'scale-str-gen.html', branches: ['building', 'infra', 'device-mechanical-contraption', 'householdfurnishing-writing-board', 'device-machine-work-line', 'infra-route-road', 'infra-route-path', 'infra-route-track', 'infra-route-bridge', 'resource-material-metal-pipe', 'sports-play-playground', 'infra-route-platform-skatepark', 'device-householdappliance-heating', 'device-householdappliance-stove', 'building-part-fixture', 'infra-publicutility-solar', 'infra-publicutility-antenna', 'device-householdappliance-oven', 'device-householdappliance-extractor', 'device-householdappliance-laundry', 'device-householdappliance-fridge', 'device-householdappliance-microwave',
    'infra-marker-sign', 'infra-marker-banner', 'infra-monument-plinth', 'infra-monument-totem', 'infra-monument-altar', 'infra-monument-grave', 'infra-monument-fountain', 'building-part-fixture-fireplace'] },
  { id: 'build-prefab', name: 'Str part', file: 'scale-str-part.html', branches: ['building-part-roof-chimney', 'building-part-wall-window', 'building-part-pillar', 'infra-route-tunnel', 'device-mechanical-contraption-puzzle', 'infra-route-ramp', 'building-part-wall-door', 'infra-barrier-gate', 'building-part-floor', 'building-part-roof', 'building-part-wall', 'infra-barrier-rampart', 'infra-barrier-gate-arch', 'building-part-wall-doorway', 'building-part-stairs', 'portable-ladder', 'infra-route-platform'] },
  { id: 'nature-flora', name: 'Env flora', file: 'scale-env-flora.html', branches: ['nature-flora'] },
  { id: 'env-gen', name: 'Env gen', file: 'scale-env-gen.html', branches: ['nature'] },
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

const TOP_VIEW = new Set(['container-kitchenware-plate', 'householdfurnishing-softfurnishing-rug', 'householdfurnishing-softfurnishing-mat',
  'building-part-floor', 'nature-remains', 'nature-terrain-ground']);

export const byLongest = (kind) => ownLongest(kind) && !TOP_VIEW.has(kind);

const SHORT_RULER = new Set(['nature-terrain-rock-pebble', 'nature-remains-deadwood-branch',
  'nature-flora-plant-flower', 'nature-flora-plant-grass', 'nature-flora-fungi', 'container-vessel-bottle',
  'container-bulkcontainer-box-chest', 'container-carried-bucket', 'nondurable-food',
  'handheldtool-weapon-melee-dagger', 'actor-held-weapon-ranged-arrow']);

const SHORT_RULER_BRANCHES = ['resource-currency', 'householdfurnishing-writing-document-scroll', 'resource-material-metal-key', 'householdfurnishing-writing-document-book', 'handheldtool-utensil'];

const SHORT_RULER_HEIGHT = 0.6;

const rulerHeight = (kind) =>
  SHORT_RULER.has(kind) || SHORT_RULER_BRANCHES.some((b) => kindIs(kind, b))
    ? SHORT_RULER_HEIGHT
    : undefined;

const WIDE_ROW = new Set(['infra-vehicle-water-ship', 'infra-vehicle-water-boat', 'nature-terrain-mountain']);

const SKIP = new Set([
  'ken-pirate/ship-pirate-small', 'ken-pirate/ship-pirate-medium', 'ken-pirate/ship-pirate-large',
  'ken-pirate/ship-ghost', 'ken-pirate/ship-wreck',
  'kay-dun-1/book-open-a', 'kay-dun-1/book-open-b', 'kay-tools/journal-open',
  'quat-rpg/book-1-open', 'quat-rpg/book-2-open',
  'quat-rpg/book-3-open', 'quat-rpg/book-4-open',
]);

const SKIP_RULE = (m) => m.kind === 'container-vessel-bottle' && /(^|-)empty$/.test(m.name);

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
