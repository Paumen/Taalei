import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readKindTree } from './kinds.mjs';
import { isExempt, scaleTagOf, SCALE_PREFIX } from '../../lint/rules.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const VARS = JSON.parse(readFileSync(join(ROOT, 'lint', 'variables.json'), 'utf8'));

const SIZES = {
  'actor-figure': 1.7,

  'nature-fauna-bird': 0.3,
  'nature-fauna-fish': 0.3,
  'nature-fauna-fish-chondrichthyes': 3,
  'nature-fauna-insect': 0.05,
  'nature-fauna-starfish': 0.2,
  'nature-fauna-coral': 0.4,
  'nature-flora-plant-bush': 1.2,
  'nature-flora-plant-flower': 0.3,
  'nature-flora-plant-grass': 0.4,
  'nature-flora-plant-leafy': 0.6,
  'nature-flora-tree': 8,
  'nature-flora-tree-conifer': 10,
  'nature-flora-tree-palm': 8,
  'nature-flora-waterplant-cattail': 1.5,
  'nature-flora-waterplant-lilypad': 0.3,
  'nature-flora-fungi': 0.1,
  'nature-remains-bone-fish': 0.3,
  'nature-remains-bone-limb': 0.3,
  'nature-remains-bone-ribcage': 0.6,
  'nature-remains-bone-skull': 0.2,
  'nature-remains-bone-skull-human': 0.2,
  'nature-remains-deadwood-branch': 1,
  'nature-remains-deadwood-stump': 0.8,
  'nature-remains-deadwood-tree': 8,
  'nature-remains-shell': 0.08,
  'nature-terrain-rock-boulder': 1.5,
  'nature-terrain-rock-cobble': 0.25,
  'nature-terrain-rock-pebble': 0.15,

  'container-carried-bag': 0.5,
  'container-carried-bag-kit': 0.3,
  'container-carried-bag-sack': 0.45,
  'container-bulkcontainer-barrel': 0.9,
  'container-bulkcontainer-barrel-metal': 0.9,
  'container-carried-basket': 0.4,
  'container-vessel-bottle': 0.28,
  'container-kitchenware-bottle': 0.25,
  'container-vessel-bottle-glass': 0.3,
  'container-vessel-bottle-lab': 0.2,
  'container-vessel-bottle-vial': 0.18,
  'container-carried-bucket': 0.3,
  'container-carried-bucket-tub': 0.6,
  'container-vessel-can': 0.12,
  'container-carried-gas': 0.4,
  'container-carried-water': 0.5,
  'container-bulkcontainer-box-cargo': 6,
  'nondurable-food-animal-dairy-milk': 0.2,
  'container-bulkcontainer-box-chest': 0.8,
  'container-bulkcontainer-box-coffin': 2,
  'container-bulkcontainer-box-crate': 0.6,
  'container-bulkcontainer-box-crate-ammo': 0.3,
  'container-bulkcontainer-box-crate-cardboard': 0.4,
  'container-vessel-pack-food': 0.25,
  'container-bulkcontainer-box-crate-cube': 0.6,
  'container-bulkcontainer-box-crate-produce': 0.5,
  'container-bulkcontainer-box-crate-futuristic': 0.6,
  'container-bulkcontainer-cylinder': 0.8,
  'container-bulkcontainer-box-dumpster': 1.8,
  'container-vessel-pot': 0.4,
  'container-vessel-pot-jar': 0.15,
  'container-vessel-pot-urn': 0.5,
  'container-vessel-pot-vase': 0.5,
  'householdfurnishing-decor-seasonal-gift': 0.3,
  'container-bulkcontainer-trashcan': 0.9,
  'device-householdappliance-kitchen-blender': 0.4,
  'device-householdappliance-extractor': 0.9,
  'device-householdappliance-fridge': 1.8,
  'device-householdappliance-kitchen': 0.4,
  'device-householdappliance-kitchen-coffeemaker': 0.35,
  'device-householdappliance-microwave': 0.5,
  'device-householdappliance-laundry': 0.85,
  'device-householdappliance-oven': 0.9,
  'device-householdappliance-kitchen-toaster': 0.3,
  'device-machine-public-arcade': 1.8,
  'device-consumerelectronics-audio': 0.5,
  'device-consumerelectronics-computer': 0.5,
  'device-consumerelectronics-computer-tower': 0.45,
  'device-consumerelectronics-audio-radio': 0.3,
  'device-consumerelectronics-screen': 0.7,
  'device-consumerelectronics-screen-monitor': 0.55,
  'device-mechanical-instrument-measuring-telescope': 1.2,
  'actor-worn-apparel': 0.7,
  'actor-worn-apparel-bag': 0.3,
  'actor-worn-apparel-footwear': 0.28,
  'actor-worn-apparel-glasses': 0.15,
  'actor-worn-apparel-headgear': 0.3,
  'actor-worn-apparel-quiver': 0.6,
  'actor-worn-umbrella': 0.9,
  'actor-worn-armor': 0.4,
  'actor-worn-armor-shield': 0.7,
  'householdfurnishing-writing-document-book-closed': 0.25,
  'householdfurnishing-writing-document-book-open': 0.4,
  'resource-material-metal-key': 0.08,
  'householdfurnishing-writing-document-scroll': 0.3,
  'householdfurnishing-writing-document-scroll-rolled': 0.3,
  'sports-equipment-target': 1.2,
  'sweep-target-dummy': 1.8,
  'handheldtool-craft': 0.3,
  'handheldtool-craft-blade': 0.25,
  'handheldtool-craft-brush': 0.2,
  'handheldtool-field-garden': 0.3,
  'handheldtool-craft-gripper': 0.25,
  'handheldtool-craft-hammer': 0.35,
  'handheldtool-craft-saw': 0.5,
  'handheldtool-craft-screwdriver': 0.2,
  'handheldtool-craft-shaping': 0.25,
  'handheldtool-craft-wrench': 0.25,
  'device-mechanical-contraption-trap': 0.3,
  'device-mechanical-forge': 0.8,
  'device-mechanical-forge-anvil': 0.5,
  'device-mechanical-forge-grinder': 0.8,
  'householdfurnishing-writing-supplies-office': 0.15,
  'householdfurnishing-writing-supplies-tools': 0.15,
  'handheldtool-field': 1.5,
  'handheldtool-field-broom': 1.3,
  'handheldtool-field-pickaxe': 0.9,
  'handheldtool-field-pitchfork': 1.5,
  'handheldtool-field-rake': 1.6,
  'handheldtool-field-rod': 2.5,
  'handheldtool-field-scythe': 1.7,
  'handheldtool-field-shovel': 1.2,
  'handheldtool-weapon-magic': 1.2,
  'handheldtool-weapon-magic-staff': 1.8,
  'handheldtool-weapon-melee-axe-double': 1,
  'handheldtool-weapon-melee-axe-single': 0.7,
  'handheldtool-weapon-melee-club': 0.8,
  'handheldtool-weapon-melee-dagger': 0.35,
  'handheldtool-weapon-melee-spear': 2.2,
  'handheldtool-weapon-melee-sword': 1,
  'handheldtool-weapon-melee-sword-broad': 1.2,
  'handheldtool-weapon-melee-sword-curved': 1,
  'handheldtool-weapon-melee-warhammer': 0.7,
  'actor-held-weapon-ranged-arrow': 0.75,
  'handheldtool-weapon-ranged-bow': 1.5,
  'handheldtool-weapon-ranged-crossbow': 0.8,
  'handheldtool-weapon-ranged-firearm': 1.2,
  'handheldtool-weapon-ranged-firearm-handgun': 0.35,
  'actor-held-weapon-ranged-firearm-handgun-revolver': 0.3,
  'handheldtool-weapon-ranged-firearm-rifle': 1.15,
  'actor-held-weapon-ranged-firearm-rifle-sniper': 1.2,
  'handheldtool-weapon-ranged-firearm-shotgun': 1.1,
  'handheldtool-weapon-ranged-firearm-smg': 0.6,
  'handheldtool-weapon-ranged-launcher': 1,
  'device-mechanical-siege-cannon': 2,
  'nondurable-food-baked-bread': 0.3,
  'nondurable-food-baked-bread-baguette': 0.6,
  'nondurable-food-baked-bread-bun': 0.1,
  'nondurable-food-baked-cake': 0.25,
  'nondurable-food-baked-pastry': 0.25,
  'nondurable-food-baked-pastry-cookie': 0.08,
  'householdfurnishing-decor-seasonal-gingerbread': 0.12,
  'nondurable-food-baked-pastry-croissant': 0.15,
  'nondurable-food-baked-pastry-cupcake': 0.07,
  'nondurable-food-baked-pastry-donut': 0.1,
  'nondurable-food-baked-pastry-waffle': 0.15,
  'nondurable-food-baked-pie': 0.25,
  'nondurable-food-animal-dairy': 0.1,
  'nondurable-food-animal-dairy-cheese': 0.25,
  'nondurable-food-animal-egg': 0.06,
  'nondurable-food-meal-sushi': 0.06,
  'nondurable-food-produce-fruit': 0.1,
  'nondurable-food-produce-fruit-apple': 0.08,
  'nondurable-food-produce-fruit-avocado': 0.12,
  'nondurable-food-produce-fruit-banana': 0.2,
  'nondurable-food-produce-fruit-cherry': 0.06,
  'nondurable-food-produce-fruit-coconut': 0.15,
  'nondurable-food-produce-fruit-grape': 0.15,
  'nondurable-food-produce-fruit-lemon': 0.08,
  'nondurable-food-produce-fruit-mango': 0.12,
  'nondurable-food-produce-fruit-melon': 0.3,
  'nondurable-food-produce-fruit-orange': 0.08,
  'nondurable-food-produce-fruit-pear': 0.1,
  'nondurable-food-produce-fruit-pineapple': 0.3,
  'nondurable-food-meal': 0.25,
  'nondurable-food-animal-meat': 0.3,
  'nondurable-food-animal-meat-ham': 0.2,
  'nondurable-food-animal-meat-patty': 0.1,
  'nondurable-food-animal-meat-roast': 0.35,
  'nondurable-food-animal-meat-sausage': 0.18,
  'nondurable-food-animal-meat-steak': 0.2,
  'nondurable-food-meal-burger': 0.12,
  'nondurable-food-meal-sandwich': 0.15,
  'nondurable-food-confectionery': 0.12,
  'nondurable-food-confectionery-icecream': 0.12,
  'nondurable-food-confectionery-lollipop': 0.15,
  'nondurable-food-produce-vegetable-broccoli': 0.18,
  'nondurable-food-produce-vegetable-corn': 0.25,
  'nondurable-food-produce-vegetable-eggplant': 0.2,
  'nondurable-food-produce-vegetable-leafy': 0.25,
  'nondurable-food-produce-vegetable-onion': 0.08,
  'nondurable-food-produce-vegetable-pepper': 0.12,
  'nondurable-food-produce-vegetable-pumpkin': 0.3,
  'nondurable-food-produce-vegetable-root': 0.15,
  'nondurable-food-produce-vegetable-root-carrot': 0.2,
  'nondurable-food-produce-vegetable-tomato': 0.08,
  'building-part-fixture-bath': 1.7,
  'householdfurnishing-furniture-mirror': 0.6,
  'building-part-fixture-shower': 2.1,
  'building-part-fixture-toilet-toilet': 0.75,
  'building-part-fixture-toilet-roll': 0.11,
  'nondurable-nonfood-toiletroll': 0.11,
  'building-part-fixture-towelrail': 0.6,
  'householdfurnishing-decor-mount': 0.6,
  'householdfurnishing-furniture-bed': 2,
  'householdfurnishing-furniture-bed-bunk': 2,
  'householdfurnishing-furniture-bed-king': 2.1,
  'building-part-fixture-counter': 0.9,
  'building-part-fixture-sink': 0.9,
  'householdfurnishing-furniture-seating-bench-backrest': 0.85,
  'householdfurnishing-furniture-seating-bench-nobackrest': 0.45,
  'householdfurnishing-furniture-seating-chair': 0.9,
  'householdfurnishing-furniture-seating-chair-desk': 1,
  'householdfurnishing-furniture-seating-chair-lounge': 0.85,
  'householdfurnishing-furniture-seating-sofa': 0.85,
  'householdfurnishing-furniture-seating-stool': 0.45,
  'householdfurnishing-furniture-seating-stool-bar': 0.75,
  'householdfurnishing-furniture-storage-bookcase': 1.8,
  'householdfurnishing-furniture-storage-wardrobe': 1.8,
  'householdfurnishing-furniture-storage-dresser': 1,
  'householdfurnishing-furniture-storage-shelf': 0.8,
  'householdfurnishing-furniture-storage-rack': 1.8,
  'householdfurnishing-furniture-storage-rack-coat': 1.7,
  'householdfurnishing-furniture-storage-rack-weapon': 1.2,
  'householdfurnishing-furniture-table': 0.75,
  'householdfurnishing-furniture-table-desk': 0.75,
  'householdfurnishing-furniture-table-round': 0.75,
  'householdfurnishing-furniture-table-side': 0.55,
  'householdfurnishing-furniture-table-square': 0.75,
  'nondurable-nonfood-candle': 0.2,
  'householdfurnishing-decor-fire-brazier': 0.7,
  'householdfurnishing-light-floor': 1.5,
  'householdfurnishing-light-table': 0.45,
  'householdfurnishing-light-lantern': 0.3,
  'portable-light-torch': 0.6,
  'householdfurnishing-softfurnishing-curtain': 1.2,
  'householdfurnishing-softfurnishing-pillow': 0.6,
  'householdfurnishing-softfurnishing-rug': 2,
  'container-kitchenware-board': 0.4,
  'container-kitchenware-cookpot': 0.35,
  'container-kitchenware-cookpot-cauldron': 0.6,
  'container-kitchenware-kettle': 0.25,
  'container-kitchenware-pan': 0.45,
  'container-kitchenware-pan-frying': 0.45,
  'handheldtool-utensil': 0.3,
  'handheldtool-utensil-knife': 0.3,
  'handheldtool-utensil-rollingpin': 0.45,
  'handheldtool-utensil-spatula': 0.3,
  'handheldtool-utensil-spoon': 0.3,
  'handheldtool-utensil-whisk': 0.28,
  'container-kitchenware-bowl': 0.2,
  'container-kitchenware-condiment': 0.15,
  'handheldtool-utensil-cutlery': 0.2,
  'handheldtool-utensil-cutlery-chopsticks': 0.23,
  'container-kitchenware-drinkware-cup': 0.1,
  'container-kitchenware-drinkware-glass': 0.15,
  'container-kitchenware-drinkware-goblet': 0.18,
  'container-kitchenware-drinkware-mug': 0.12,
  'container-kitchenware-drinkware-takeaway': 0.18,
  'container-kitchenware-drinkware-tankard': 0.16,
  'container-kitchenware-plate': 0.26,
  'container-kitchenware-serving': 0.4,
  'container-kitchenware-serving-stand': 0.35,
  'container-kitchenware-serving-tray': 0.4,
  'device-mechanical-instrument-musical-string': 1,
  'actor-held-sport-ball': 0.22,
  'sports-play-toy': 0.3,
  'resource-material-crop-hay': 1.5,
  'resource-material-metal-raw': 0.2,
  'resource-material-stone-brick': 0.4,
  'resource-material-wood-log': 0.5,
  'resource-material-wood-plank': 1.5,
  'infra-vehicle-air-space': 20,
  'infra-vehicle-land-cart': 2.5,
  'infra-vehicle-land-truck': 4.5,
  'infra-vehicle-land-car': 4.5,
  'infra-vehicle-land-wheelchair': 1,
  'infra-vehicle-land-handcart': 1.4,
  'container-bulkcontainer-box-pallet': 1.2,
  'infra-vehicle-water-boat': 4,
  'infra-vehicle-water-ship': 30,

  'infra-route-bridge-section': 4,
  'infra-route-platform-dock': 6,
  'building-part-stairs': 3,
  'building-part-stairs-curved': 3,
  'building-part-stairs-open': 3,
  'infra-route-ramp': 3,
  'building-part-stairs-step': 1.5,
  'infra-barrier-fence': 1.2,
  'infra-barrier-fence-postrail': 1.2,
  'infra-barrier-fence-gate': 1.2,
  'infra-barrier-hedge': 1,
  'infra-barrier-post': 1.2,
  'infra-barrier-railing': 1,
  'infra-barrier-roadblock-cone': 0.7,
  'infra-barrier-roadblock-jersey': 2,
  'infra-barrier-roadblock-barricade': 1.5,
  'building-whole-military': 9,
  'building-whole-religious-church': 12,
  'building-whole-religious-crypt': 3,
  'building-whole-religious-shrine': 3,
  'building-whole-residential-house': 7.5,
  'building-whole-military-watchtower': 12,
  'building-whole-work-commercial-skyscraper': 12,
  'building-whole-work-agricultural': 7.5,
  'building-whole-work-agricultural-silo': 8,
  'building-whole-work-commercial': 6,
  'building-whole-work-agricultural-mill': 10,
  'building-whole-work-industrial-workshop': 6,
  'portable-canopy-gazebo': 3,
  'portable-canopy-stall': 2.5,
  'portable-canopy-tent-camping': 2.5,
  'building-part-roof-chimney': 20,
  'sports-play-playground': 3,
  'infra-publicutility-streetfurniture-light-street': 4.5,
  'infra-marker-traffic': 3.5,
  'infra-marker-banner': 2,
  'infra-marker-flag': 1.5,
  'infra-monument-grave': 1,
  'infra-marker-mailbox': 1.2,
  'infra-marker-sign': 2,
  'infra-marker-sign-road': 2.5,
  'infra-marker-sign-post': 2,
  'infra-monument-fountain': 3,
  'infra-publicutility-streetfurniture-hydrant': 0.8,
  'device-machine-work-line-carwash': 3,
  'infra-publicutility-solar': 1.7,
  'infra-publicutility-streetfurniture-well': 2,
  'building-part-wall-door': 2.1,
  'building-part-wall-doorway': 3,
  'building-part-wall-door-single': 2.1,
  'building-part-wall-door-trap': 1,
  'building-part-floor': 3,
  'infra-route-platform-stilt': 3,
  'infra-barrier-gate-gateway': 4.5,
  'infra-barrier-gate-single': 3,
  'building-part-pillar': 3,
  'building-part-roof-unit': 3,
  'building-part-wall': 3,
  'building-part-wall-unit': 3,
  'building-part-wall-unit-doorway': 3,
  'building-part-wall-unit-window': 3,
  'building-part-wall-window': 1,
  'str-part-window-unit': 3,
};

const HIGH = new Set([
  'container-bulkcontainer-trashcan',
  'device-householdappliance-fridge',
  'device-householdappliance-laundry',
  'device-householdappliance-oven',
  'device-machine-public-arcade',
  'building-part-fixture-counter',
  'building-part-fixture-sink',
  'householdfurnishing-furniture-seating-bench-backrest',
  'householdfurnishing-furniture-seating-bench-nobackrest',
  'householdfurnishing-furniture-seating-sofa',
  'householdfurnishing-furniture-storage-bookcase',
  'householdfurnishing-furniture-table',
  'householdfurnishing-furniture-table-desk',
  'householdfurnishing-furniture-table-round',
  'householdfurnishing-furniture-table-side',
  'householdfurnishing-furniture-table-square',
  'infra-barrier-fence',
  'infra-barrier-fence-postrail',
  'infra-barrier-fence-gate',
  'infra-barrier-hedge',
  'infra-barrier-railing',
  'building-part-roof-chimney',
  'infra-marker-traffic',
  'infra-marker-mailbox',
  'infra-marker-sign-road',
  'infra-marker-sign-post',
  'infra-publicutility-streetfurniture-hydrant',
  'building-part-wall-door',
  'building-part-wall-doorway',
  'building-part-wall-door-single',
  'infra-barrier-gate-gateway',
  'building-part-wall-unit',
  'building-part-wall-unit-doorway',
  'building-part-wall-unit-window',
  'str-part-window-unit',
]);

const DROPPED_KINDS = [
  'nature-flora-plant',
  'nature-flora-waterplant',
  'nature-remains-bone',
  'nature-remains-bone-spine',
  'nature-remains-deadwood',
  'nature-terrain-rock-formation',
  'nature-terrain-ground',
  'nature-terrain-ground-field',
  'nature-terrain-ground-patch',
  'infra-route-path',
  'nature-terrain-ground-pit',
  'nature-terrain-mountain',
  'device-mechanical-instrument-musical',
  'infra-monument-statue',
  'sports-play-toy',
  'sports-play-toy-miniature',
  'sports-play-toy-outdoor',
  'sports-play-toy-puzzle',
  'device-consumerelectronics-audio',
  'handheldtool-weapon-melee',
  'handheldtool-weapon-ranged',
  'handheldtool-weapon-ranged-throwing',
  'nondurable-food-baked-grain',
  'nondurable-food-produce-vegetable',
  'resource-material-fastener',
  'infra-vehicle-land-train',
  'infra-route-bridge-long',
  'portable-canopy-tent',
  'building-part-floor',
  'building-part-roof',
  'infra-barrier-rampart',
  'infra-route-platform-deck',
  'sports-equipment-gear-gym',
  'infra-vehicle-air',
  'building-part-roof-chimney',
];

const SCALE_SIZES = {
  'nature-flora-plant-cactus': { small: 0.3, big: 1.5 },
  'nature-flora-plant-leafy': { small: 0.3, big: 1.2 },
  'container-bulkcontainer-box-crate': { small: 0.3, big: 1.2 },
  'container-vessel-pot': { small: 0.2, big: 0.8 },
  'sports-equipment-target': { small: 0.5 },
  'handheldtool-weapon-melee-sword': { small: 0.6, big: 1.4 },
  'householdfurnishing-furniture-storage-wardrobe': { small: 0.7 },
  'householdfurnishing-softfurnishing-rug': { small: 0.5 },
  'container-kitchenware-condiment': { big: 0.25 },
  'resource-material-metal-raw': { small: 0.06 },
  'resource-material-wood-log': { big: 2 },
  'infra-vehicle-water-ship': { big: 250 },
  'portable-ladder': { small: 2, big: 4 },
  'infra-barrier-fence-postrail': { small: 0.6, big: 2 },
  'infra-barrier-fence-gate': { small: 0.6, big: 2 },
  'building-part-roof-chimney': { small: 10, big: 40 },
  'infra-marker-flag': { small: 0.75, big: 4 },
  'infra-marker-sign': { big: 4 },
  'building-part-floor': { small: 1.5, big: 6 },
  'building-part-pillar': { small: 1.5, big: 6 },
};

const DROPPED_TAGS = VARS.exemptTags;

const STOREYS = {
  'storeys-0-5': 0.5,
  'storeys-1': 1,
  'storeys-1-5': 1.5,
  'storeys-2': 2,
  'storeys-3': 3,
  'storeys-4': 4,
  'storeys-5': 5,
  'storeys-6': 6,
};
const STOREY_M = 3;
const ROOF_M = 1.5;
const SHAKY = 0.3;
const EDGE = 0.002;
const MAX_UNITS = 10;

const isBuilding = (kind) => kind === 'building-whole' || kind.startsWith('building-whole-');
const depth = (kind) => kind.split('-').length;
const round3 = (v) => Math.round(v * 1000) / 1000;

const wmedian = (items) => {
  const sorted = [...items].sort((a, b) => a[0] - b[0]);
  const total = sorted.reduce((sum, [, w]) => sum + w, 0);
  let acc = 0;
  for (let i = 0; i < sorted.length; i++) {
    acc += sorted[i][1];
    if (Math.abs(acc - total / 2) < 1e-9 && i + 1 < sorted.length) return (sorted[i][0] + sorted[i + 1][0]) / 2;
    if (acc > total / 2) return sorted[i][0];
  }
  return sorted.at(-1)[0];
};

const fittable = (pts) => {
  if (pts.length < 3) return false;
  const xs = pts.map((p) => p.x);
  return Math.max(...xs) - Math.min(...xs) >= 1;
};

const fit = (pts, weighted) => {
  const w = pts.map((p) => (weighted ? Math.sqrt(p.d) : 1));
  const slopes = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      if (pts[i].x === pts[j].x) continue;
      slopes.push([(pts[j].y - pts[i].y) / (pts[j].x - pts[i].x), w[i] * w[j]]);
    }
  }
  const slope = wmedian(slopes);
  const icpt = wmedian(pts.map((p, i) => [p.y - slope * p.x, w[i]]));
  const mad = wmedian(pts.map((p, i) => [Math.abs(p.y - (icpt + slope * p.x)), w[i]]));
  return { slope, icpt, mad };
};

const realOf = (model) => {
  if (isBuilding(model.kind)) {
    const tag = (model.tags ?? []).find((t) => t in STOREYS);
    if (tag) return { real: STOREYS[tag] * STOREY_M + ROOF_M, high: true };
    const flat = SIZES[model.kind];
    return flat === undefined ? null : { real: flat, high: true };
  }
  const scale = scaleTagOf(model)?.[0]?.slice(SCALE_PREFIX.length);
  const real = scale ? SCALE_SIZES[model.kind]?.[scale] : SIZES[model.kind];
  if (real === undefined) return null;
  return { real, high: HIGH.has(model.kind), group: scale ? `${model.kind} ${SCALE_PREFIX}${scale}` : model.kind };
};

const counted = (model) => {
  if (DROPPED_KINDS.includes(model.kind) || isExempt(model, VARS)) return false;
  if (!(model.kind in SIZES) && depth(model.kind) < 3) return false;
  if ((model.tags ?? []).some((t) => DROPPED_TAGS.includes(t))) return false;
  return true;
};

const gather = () => {
  const catalog = JSON.parse(readFileSync(join(ROOT, 'catalog', 'build', 'catalog.json'), 'utf8'));
  const bySize = [...catalog.models].sort((a, b) => Math.max(...a.wdh) - Math.max(...b.wdh));
  const cut = Math.floor(bySize.length * EDGE);
  const edges = new Set(bySize.slice(0, cut));
  const picked = [];
  for (const model of catalog.models) {
    if (edges.has(model) || Math.max(...model.wdh) > MAX_UNITS || !counted(model)) continue;
    const assumed = realOf(model);
    if (!assumed) continue;
    const u = assumed.high ? model.wdh[2] : Math.max(...model.wdh);
    if (!(u > 0)) continue;
    picked.push({
      kit: model.collection ?? model.kit, name: model.collection ? `${model.kit}/${model.name}` : model.name,
      kind: assumed.group ?? model.kind,
      shape: [...model.wdh.slice(0, 2).sort((a, b) => a - b), model.wdh[2]].join(','),
      u, real: assumed.real, high: assumed.high,
      at: assumed.high && !isBuilding(model.kind) ? assumed.real * Math.max(...model.wdh) / model.wdh[2] : assumed.real,
    });
  }
  return picked;
};

const pointsOf = (models) => {
  const groups = new Map();
  for (const m of models) {
    const key = m.kind;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  }
  const pts = [];
  for (const [kind, members] of groups) {
    const ratios = members.map((m) => Math.log2(m.u / m.real)).sort((a, b) => a - b);
    const reals = members.map((m) => m.at).sort((a, b) => a - b);
    const mid = (arr) => (arr.length % 2 ? arr[(arr.length - 1) / 2] : (arr[arr.length / 2 - 1] + arr[arr.length / 2]) / 2);
    pts.push({
      kind, n: members.length, d: new Set(members.map((m) => m.shape)).size,
      x: round3(Math.log2(mid(reals))), y: round3(mid(ratios)), members,
    });
  }
  return pts.sort((a, b) => a.kind.localeCompare(b.kind));
};

const build = (models, weighted) => {
  const byKit = new Map();
  for (const m of models) {
    if (!byKit.has(m.kit)) byKit.set(m.kit, []);
    byKit.get(m.kit).push(m);
  }
  const kits = [];
  const all = [];
  for (const [kit, members] of byKit) {
    const pts = pointsOf(members);
    if (!fittable(pts)) continue;
    const { slope, icpt, mad } = fit(pts, weighted);
    const loo = pts.map((_, i) => pts.filter((__, j) => j !== i)).filter(fittable).map((rest) => fit(rest, weighted).slope);
    const range = loo.length ? [round3(Math.min(...loo)), round3(Math.max(...loo))] : null;
    const scored = members.map((m) => ({
      name: m.name, kind: m.kind, u: m.u, real: m.real, high: m.high, kit,
      res: round3(Math.log2(m.u / m.real) - (icpt + slope * Math.log2(m.at))),
    })).sort((a, b) => b.res - a.res);
    const up = scored[0];
    const down = scored.at(-1);
    const strip = ({ kit: _kit, ...rest }) => rest;
    kits.push({
      kit, n: pts.length, slope: round3(slope), icpt: round3(icpt), mad: round3(mad),
      range, shaky: !range || range[1] - range[0] > SHAKY,
      pts: pts.map((p) => ({
        kind: p.kind, n: p.n, d: p.d, x: p.x, y: p.y,
        res: round3(p.y - (icpt + slope * p.x)),
      })),
      up: strip(up), down: strip(down),
    });
    all.push(...scored);
  }
  kits.sort((a, b) => a.slope - b.slope);
  const refPts = pointsOf(models);
  const ref = fit(refPts, weighted);
  const top = all.sort((a, b) => Math.abs(b.res) - Math.abs(a.res)).slice(0, 50);
  return { kits, ref: { slope: round3(ref.slope), icpt: round3(ref.icpt) }, top };
};

const models = gather();
const payload = { weighted: build(models, true), plain: build(models, false) };

const sizeRows = [...Object.entries(SIZES), ...Object.entries(SCALE_SIZES)
  .flatMap(([kind, by]) => Object.entries(by).map(([scale, real]) => [`${kind} ${SCALE_PREFIX}${scale}`, real]))]
  .filter(([k]) => !DROPPED_KINDS.includes(k))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([kind, real]) => ({ kind, real, high: HIGH.has(kind.split(' ')[0]) || isBuilding(kind), storeys: isBuilding(kind) }));

const curveKinds = [...readKindTree().keys()].sort().map((kind) => {
  const building = isBuilding(kind);
  const row = { kind, real: SIZES[kind], scale: SCALE_SIZES[kind], high: HIGH.has(kind) || building || undefined, storeys: building || undefined };
  if (DROPPED_KINDS.includes(kind) || isExempt({ kind }, VARS)) return { ...row, curve: false, reason: 'dropped' };
  if (!(kind in SIZES) && depth(kind) < 3) return { ...row, curve: false, reason: 'too broad' };
  if (row.real === undefined && !row.scale && !building) return { ...row, curve: false, reason: 'no real size' };
  return { ...row, curve: true };
});
writeFileSync(join(ROOT, 'catalog', 'build', 'size-curves.json'), JSON.stringify({
  kits: payload.weighted.kits.map(({ kit, n, slope, mad, range, shaky }) => ({ kit, n, slope, scatter: mad, range, shaky })),
  droppedTags: DROPPED_TAGS,
  storeyM: STOREY_M,
  roofM: ROOF_M,
  kinds: curveKinds,
}, null, 1) + '\n');

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Taaleiland — Curves: kit size curves</title>
<meta name="description" content="Each kit's model sizes against a real-world size table, fitted per kit: flat keeps real proportions, falling enlarges small things.">
<meta name="catalogus-versie" content="">
<meta name="catalogus-gebouwd" content="">
<link rel="stylesheet" href="catalog.css"><link rel="icon" href="data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><text y='14' font-size='14'>🏝️</text></svg>">
<style>
:root{--toy:#b8563a; --lin:#3d6f8e; --sel:#2f2a26; --pill:#ece4d8; --rand:#e2d8c9}
@media (prefers-color-scheme:dark){:root{--toy:#d9765a; --lin:#6fa0c2; --sel:#ece3d8; --pill:#2f2b28; --rand:#3a3532}}
.curves{font:13px/1.4 system-ui,sans-serif;padding-block:6px 18px;padding-inline:16px}

.tabs{display:flex;gap:2px;border-bottom:1px solid var(--rand);margin-bottom:8px}
.tabs button{appearance:none;background:none;border:0;border-bottom:2px solid transparent;color:var(--inkt-zacht);
  font:600 12.5px/1 system-ui,sans-serif;letter-spacing:.02em;padding:7px 10px;cursor:pointer;margin-bottom:-1px}
.tabs button[aria-selected="true"]{color:var(--inkt);border-bottom-color:var(--toy)}
.tabs button:focus-visible{outline:2px solid var(--lin);outline-offset:-2px}

.top{display:flex;gap:4px 12px;flex-wrap:wrap;align-items:baseline;color:var(--inkt-zacht);font-size:12px}
.top b{color:var(--inkt);font-weight:600}
.chart{background:var(--papier-diep);border-radius:4px;margin-top:6px}
svg{display:block;width:100%;height:auto}
.gridl{stroke:var(--raster-fijn);stroke-width:1}
.axis{fill:var(--inkt-zacht);font-size:19px}
.axis.t{font-size:16px}
.kitline{fill:none;stroke-width:1.4;opacity:.5;cursor:pointer}
.kitline.dim{opacity:.08}
.kitline.sel{opacity:1;stroke-width:3;stroke:var(--sel)}
.kitline.shaky{stroke-dasharray:1 5;stroke-linecap:round;stroke-width:2.4}
.pt{opacity:0;cursor:pointer}
.pt.sel{opacity:1}
.lbl{font-size:19px;fill:var(--inkt);pointer-events:none;paint-order:stroke;stroke:var(--papier-diep);stroke-width:5px;stroke-linejoin:round}
.ref{stroke:var(--raster-zwaar);stroke-width:1;stroke-dasharray:4 3}
.seg button{appearance:none;font:inherit;margin-left:4px;padding:1px 7px;border:1px solid var(--raster-zwaar);
  border-radius:9px;background:none;color:var(--inkt-zacht);cursor:pointer}
.seg button[aria-pressed="true"]{background:var(--pill);border-color:var(--toy);color:var(--inkt);font-weight:600}
.seg button:focus-visible{outline:2px solid var(--lin);outline-offset:1px}
.info{min-height:2.6em;margin-top:6px;font-variant-numeric:tabular-nums;font-size:12.5px}
.info b{font-weight:600}

table{border-collapse:collapse;width:100%;margin-top:8px;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:3px 8px 3px 0;border-bottom:1px solid var(--raster-fijn);white-space:nowrap}
th{color:var(--inkt-zacht);font-weight:500;font-size:11px;letter-spacing:.03em;text-transform:uppercase;cursor:pointer}
td.n,th.n{text-align:right}
tr.row{cursor:pointer}
tr.row.sel td{background:var(--pill)}
tr.row:focus-visible{outline:2px solid var(--lin);outline-offset:-2px}
.bar{display:inline-block;height:9px;vertical-align:middle;border-radius:1px}
.wrap{overflow-x:auto}
.muted{color:var(--inkt-zacht)}
.res{font-weight:600}
.shk{color:var(--toy);font-weight:600}
.nm{display:inline-block;max-width:96px;overflow:hidden;text-overflow:ellipsis;vertical-align:bottom}

.sizes{columns:190px;column-gap:16px;margin-top:6px;font-variant-numeric:tabular-nums;font-size:12px}
.sizes div{break-inside:avoid}
.sizes span{color:var(--inkt)}
details{margin-top:12px;font-size:12px;color:var(--inkt-zacht)}
summary{cursor:pointer}
summary:focus-visible{outline:2px solid var(--lin);outline-offset:2px}

.rules{display:grid;gap:14px;margin-top:4px;max-width:62ch}
.rule h3{margin:0 0 4px;font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--inkt-zacht);font-weight:600}
.rule p{margin:0 0 5px;color:var(--inkt-zacht);font-size:12.5px}
.rule ul{margin:0;padding-left:16px;font-size:12.5px}
.rule li{margin:1px 0}
.rule li code,.rule p code{font:12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--inkt)}
.kw{color:var(--toy);font-weight:600}
.kwin{color:var(--lin);font-weight:600}
</style>
</head>
<body>

<header class="kop">
  <nav class="paginabalk" aria-label="Pages">
    <a href="../../index.html">Catalog</a>
    <a href="scale-obj-gen.html">Scale</a>
    <span aria-current="page">Info</span>
    <a href="judge.html">Judge</a>
    <a href="tbd.html">TBD</a>
    <a href="characters.html">Characters</a>
    <a href="../../scenes/view.html">Scenes</a>
  </nav>

  <nav class="paginabalk sub-bar" aria-label="Overview pages">
    <a href="overview.html">Info</a>
    <span aria-current="page">Curves</span>
  </nav>
</header>

<main class="curves">
<div class="tabs" role="tablist">
  <button id="tab-curves" role="tab" aria-controls="panel-curves" aria-selected="true">Curves</button>
  <button id="tab-outliers" role="tab" aria-controls="panel-outliers" aria-selected="false">50 biggest outliers</button>
  <button id="tab-rules" role="tab" aria-controls="panel-rules" aria-selected="false">What is counted</button>
</div>

<section id="panel-curves" role="tabpanel" aria-labelledby="tab-curves">
  <div class="top">
    <span><b>Each line is one kit</b>, fitted through its own kinds against a real-world size table.</span>
    <span>Flat = keeps real proportions.</span>
    <span>Falling = small things enlarged (toy).</span>
    <span>Dotted = unstable: leaving out one kind moves the slope more than ${SHAKY}, or too few kinds to try.</span>
    <span>Click a line or a row; click again to release.</span>
    <span class="seg">Each kind counts<button id="m-weighted" aria-pressed="true">by measurements</button><button id="m-plain" aria-pressed="false">equally</button></span>
  </div>
  <div class="chart"><svg id="c" viewBox="0 0 900 520" role="img" aria-label="Kit size curves"></svg></div>
  <div class="info" id="info"></div>
  <div class="wrap"><table id="t"><thead><tr>
    <th data-k="kit">kit</th><th class="n" data-k="n">k</th><th class="n" data-k="slope">slope</th><th data-k="slope"></th><th class="n" data-k="spread">range</th>
    <th class="n" data-k="icpt">u/m</th><th class="n" data-k="mad">scat</th>
    <th data-k="up">+ outlier</th><th data-k="down">&minus; outlier</th>
  </tr></thead><tbody></tbody></table></div>
</section>

<section id="panel-outliers" role="tabpanel" aria-labelledby="tab-outliers" hidden>
  <div class="top"><span>The 50 models furthest from <b>their own kit's line</b>, in log2. <b>+</b> drawn larger than the kit's rule, <b>&minus;</b> smaller. Click a row to see that kit's curve; click a column title to sort.</span></div>
  <div class="wrap"><table id="ot"><thead><tr>
    <th class="n" data-k="rank">#</th><th class="n" data-k="res">off line</th><th data-k="res"></th><th data-k="name">model</th><th data-k="kit">kit</th><th data-k="kind">kind</th>
    <th class="n" data-k="u">measured</th><th class="n" data-k="real">assumed</th><th class="n" data-k="res">factor</th>
  </tr></thead><tbody></tbody></table></div>
</section>

<section id="panel-rules" role="tabpanel" aria-labelledby="tab-rules" hidden>
  <div class="rules">
    <div class="rule">
      <h3>How a curve is fitted</h3>
      <p>Per kit and kind, the median model size divided by the kind's assumed real size. A Theil&ndash;Sen line through those points, in log2 on both axes, <span id="wtext"></span>. Scatter is the median absolute residual, under the same weighting. A kit needs 3 kinds spanning at least a factor 2 in real size, or it is dropped.</p>
      <p>Range is the lowest and highest slope when the line is refitted with each kind left out in turn. A kit is unstable, and drawn dotted, when that range is wider than ${SHAKY}, or when no kind can be left out without the kit falling below the minimum.</p>
    </div>
    <div class="rule">
      <h3>Buildings</h3>
      <p>A building's assumed real size is its own height, read from its <code>storeys-N</code> tag: <code>storeys &times; ${STOREY_M} m + ${ROOF_M} m</code> of roof. Buildings carrying no such tag fall back to the flat height in the table below.</p>
    </div>
    <div class="rule">
      <h3><span class="kw">Excluded</span></h3>
      <ul>
        <li>all root kinds except <code>char</code> &mdash; <code>set</code> among them</li>
        <li>all root +1 except <code>nature-flora-fungi</code></li>
        ${VARS.exemptKinds.map((k) => `<li><code>kind:${k}</code></li>`).join('\n        ')}
        ${DROPPED_TAGS.map((t) => `<li><code>tag:${t}</code></li>`).join('\n        ')}
        <li>the smallest ${EDGE * 100}% of the whole catalogue by longest side</li>
        <li>models longer than ${MAX_UNITS} units on their longest side</li>
      </ul>
    </div>
    <div class="rule">
      <h3><span class="kwin">Included</span></h3>
      <p>every kind from root +2 down to root +5, except the models sitting directly under:</p>
      <ul id="ex3"></ul>
    </div>
    <div class="rule">
      <h3>Measured by height, not longest side</h3>
      <p>Every building, plus the kinds below. Buildings sit on the size axis at their height; the others at their real longest side, the assumed height times the model's own length-to-height ratio, since a table 0.75&nbsp;m high is a 1.5&ndash;2&nbsp;m object.</p>
      <ul id="hi"></ul>
    </div>
  </div>
  <details id="szbox"><summary>Real-world size table &mdash; the longest real dimension assumed per kind, or the height where it says so</summary>
    <div class="sizes" id="sz"></div>
  </details>
</section>

</main>
<script>
const PAYLOAD = ${JSON.stringify(payload)};
const SIZE_ROWS = ${JSON.stringify(sizeRows)};
const DROPPED = ${JSON.stringify(DROPPED_KINDS)};
const HIGH_ROWS = ${JSON.stringify([...HIGH].filter((k) => !DROPPED_KINDS.includes(k)))};

const svg = document.getElementById('c'), NS = 'http://www.w3.org/2000/svg';
let mode = 'weighted', DATA = PAYLOAD[mode].kits, TOP = PAYLOAD[mode].top;
const W = 900, H = 520, L = 68, R = 16, T = 16, B = 62;
const XS = Object.values(PAYLOAD).flatMap(m => m.kits.flatMap(k => k.pts.map(p => p.x)));
const X0 = Math.min(Math.log2(0.055), Math.min(...XS) - 0.3), X1 = Math.max(Math.log2(24), Math.max(...XS) + 0.3), Y0 = Math.log2(0.055), Y1 = Math.log2(5.6);
const sx = v => L + (v - X0) / (X1 - X0) * (W - L - R);
const sy = v => T + (Y1 - v) / (Y1 - Y0) * (H - T - B);
const el = (n, a, p = svg) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p.appendChild(e); return e; };

for (const m of [0.1, 0.3, 1, 3, 10, 30, 100, 300].filter(m => Math.log2(m) >= X0 && Math.log2(m) <= X1 - 0.25)) {
  const x = sx(Math.log2(m));
  el('line', { x1: x, y1: T, x2: x, y2: H - B, class: 'gridl' });
  const t = el('text', { x, y: H - B + 28, class: 'axis', 'text-anchor': 'middle' }); t.textContent = m + ' m';
}
for (const u of [0.1, 0.3, 1, 3, 5]) {
  const y = sy(Math.log2(u));
  el('line', { x1: L, y1: y, x2: W - R, y2: y, class: 'gridl' });
  const t = el('text', { x: L - 8, y: y + 8, class: 'axis', 'text-anchor': 'end' }); t.textContent = u;
}
{ const t = el('text', { x: W - R, y: H - B + 52, class: 'axis t', 'text-anchor': 'end' }); t.textContent = 'real size of the kind'; }
{ const t = el('text', { x: W - R, y: T + 14, class: 'axis t', 'text-anchor': 'end' }); t.textContent = 'model units per real metre'; }

const gFit = el('g', {});
let ref = null;

const mix = s => { const t = Math.max(-0.15, Math.min(1.1, -s)); return \`color-mix(in oklab, var(--lin), var(--toy) \${Math.round(Math.max(0, Math.min(1, (t + 0.15) / 1.25)) * 100)}%)\`; };
const nice = k => k.replace(/^(obj|env|str)-/, '');
const sign = r => (r > 0 ? '+' : '') + r.toFixed(2);

const lines = new Map(), dots = new Map(), rows = new Map(), shaky = new Set();
const spanText = d => d.range ? d.range[0].toFixed(2) + ' to ' + d.range[1].toFixed(2) : '—';
let sel = null;
const info = document.getElementById('info');
let REST = '';

function show(k) {
  sel = k;
  for (const [id, l] of lines) l.setAttribute('class', 'kitline' + (shaky.has(id) ? ' shaky' : '') + (k ? (id === k ? ' sel' : ' dim') : ''));
  for (const [id, g] of dots) g.setAttribute('class', 'pt' + (id === k ? ' sel' : ''));
  for (const [id, r] of rows) r.classList.toggle('sel', id === k);
  if (!k) { info.textContent = REST; return; }
  const d = DATA.find(x => x.kit === k);
  const xs = d.pts.map(p => p.x), lo = 2 ** Math.min(...xs), hi = 2 ** Math.max(...xs);
  const fmt = v => v < 1 ? v.toFixed(2) : v.toFixed(0);
  const line = (o, dir) => o ? \`<br>\${dir}: <b>\${o.name}</b> — \${nice(o.kind)}, \${o.u} u \${o.high ? 'high' : 'long'} against \${o.real} m\${o.high ? ' high' : ''}, <span class="res" style="color:\${mix(-o.res / 2)}">\${sign(o.res)}</span>\` : '';
  const stab = d.range ? \`one kind left out: \${spanText(d)}\` : 'too few kinds to leave one out';
  info.innerHTML = \`<b>\${k}</b> · slope \${d.slope.toFixed(2)} · \${(2 ** d.icpt).toFixed(2)} units per m at 1 m · \${d.n} kinds · scatter \${d.mad.toFixed(2)} · covers \${fmt(lo)} – \${fmt(hi)} m\`
    + \` · <span class="\${d.shaky ? 'shk' : ''}">\${stab}\${d.shaky ? ', unstable' : ''}</span>\`
    + line(d.up, 'too large') + line(d.down, 'too small');
}
function drawFit() {
  gFit.replaceChildren();
  lines.clear(); dots.clear(); shaky.clear();
  ref = PAYLOAD[mode].ref;
  el('line', { x1: sx(X0), y1: sy(ref.icpt + ref.slope * X0), x2: sx(X1), y2: sy(ref.icpt + ref.slope * X1), class: 'ref' }, gFit);
  REST = \`Dashed line: the whole catalogue's own curve — slope \${ref.slope.toFixed(2)}. Colour: red toward toy, blue toward linear.\`;
  for (const d of DATA) {
    const xs = d.pts.map(p => p.x), lo = Math.min(...xs), hi = Math.max(...xs);
    if (d.shaky) shaky.add(d.kit);
    const l = el('line', { x1: sx(lo), y1: sy(d.icpt + d.slope * lo), x2: sx(hi), y2: sy(d.icpt + d.slope * hi), class: 'kitline' + (d.shaky ? ' shaky' : ''), stroke: mix(d.slope) }, gFit);
    l.addEventListener('click', () => show(sel === d.kit ? null : d.kit));
    lines.set(d.kit, l);
  }
  for (const d of DATA) {
    const g = el('g', { class: 'pt' }, gFit);
    for (const p of d.pts) {
      const c = el('circle', { cx: sx(p.x), cy: sy(p.y), r: 5.5, fill: 'var(--inkt)', stroke: 'var(--papier-diep)', 'stroke-width': 1 }, g);
      const txt = nice(p.kind) + (p.d > 1 ? ' ×' + p.d : '') + (p.n > p.d ? ' of ' + p.n : '');
      const flip = sx(p.x) + 10 + txt.length * 9.2 > W - R;
      const t = el('text', { x: sx(p.x) + (flip ? -10 : 10), y: sy(p.y) - 9, class: 'lbl',
        'text-anchor': flip ? 'end' : 'start' }, g);
      t.textContent = txt;
      c.addEventListener('click', () => show(null));
    }
    dots.set(d.kit, g);
  }
}

const tb = document.querySelector('#t tbody');
let sortKey = 'slope', asc = true;
const keyOf = (d, k) => k === 'spread' ? (d.range ? d.range[1] - d.range[0] : Infinity) : k === 'lo' ? Math.min(...d.pts.map(p => p.x)) : k === 'up' ? -(d.up ? d.up.res : 0) : k === 'down' ? (d.down ? d.down.res : 0) : d[k];
function render() {
  const rowsData = [...DATA].sort((a, b) => { const va = keyOf(a, sortKey), vb = keyOf(b, sortKey); return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * (asc ? 1 : -1); });
  tb.replaceChildren(); rows.clear();
  for (const d of rowsData) {
    const tr = document.createElement('tr'); tr.className = 'row'; tr.tabIndex = 0;
    const w = Math.round(Math.min(Math.abs(d.slope), 1.2) * 60);
    const cell = (o) => o ? \`<span class="nm" title="\${o.name} — \${nice(o.kind)}">\${o.name}</span> <span class="res" style="color:\${mix(-o.res / 2)}">\${sign(o.res)}</span>\` : '<span class="muted">—</span>';
    tr.innerHTML = \`<td>\${d.kit}</td><td class="n">\${d.n}</td><td class="n">\${d.slope.toFixed(2)}</td>\`
      + \`<td><span class="bar" style="width:\${w}px;background:\${mix(d.slope)}"></span></td>\`
      + \`<td class="n\${d.shaky ? ' shk' : ''}">\${spanText(d)}</td>\`
      + \`<td class="n">\${(2 ** d.icpt).toFixed(2)}</td><td class="n">\${d.mad.toFixed(2)}</td>\`
      + \`<td>\${cell(d.up)}</td><td>\${cell(d.down)}</td>\`;
    tr.addEventListener('click', () => show(sel === d.kit ? null : d.kit));
    tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(sel === d.kit ? null : d.kit); } });
    rows.set(d.kit, tr); tb.appendChild(tr);
    if (sel === d.kit) tr.classList.add('sel');
  }
}
for (const th of document.querySelectorAll('#t th[data-k]')) th.addEventListener('click', () => { const k = th.dataset.k; if (sortKey === k) asc = !asc; else { sortKey = k; asc = true; } render(); });

const ob = document.querySelector('#ot tbody');
let topKey = 'rank', topAsc = true;
function renderTop() {
  ob.replaceChildren();
  const ranked = TOP.map((o, i) => ({ ...o, rank: i + 1 }));
  ranked.sort((a, b) => { const va = a[topKey], vb = b[topKey]; return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * (topAsc ? 1 : -1); });
  ranked.forEach((o) => {
    const tr = document.createElement('tr'); tr.className = 'row'; tr.tabIndex = 0;
    const w = Math.round(Math.min(Math.abs(o.res) / 2.5, 1) * 60);
    tr.innerHTML = \`<td class="n muted">\${o.rank}</td>\`
      + \`<td class="n res" style="color:\${mix(-o.res / 2)}">\${sign(o.res)}</td>\`
      + \`<td><span class="bar" style="width:\${w}px;background:\${mix(-o.res / 2)}"></span></td>\`
      + \`<td>\${o.name}</td><td>\${o.kit}</td><td class="muted">\${nice(o.kind)}</td>\`
      + \`<td class="n">\${o.u} u\${o.high ? ' high' : ''}</td><td class="n">\${o.real} m\${o.high ? ' high' : ''}</td>\`
      + \`<td class="n">×\${(2 ** o.res).toFixed(2)}</td>\`;
    const go = () => { pick('curves'); show(o.kit); document.getElementById('panel-curves').scrollIntoView({ block: 'start' }); };
    tr.addEventListener('click', go);
    tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    ob.appendChild(tr);
  });
}
for (const th of document.querySelectorAll('#ot th[data-k]')) th.addEventListener('click', () => { const k = th.dataset.k; if (topKey === k) topAsc = !topAsc; else { topKey = k; topAsc = true; } renderTop(); });

const MODES = ['weighted', 'plain'];
function load(m) {
  mode = m;
  DATA = PAYLOAD[m].kits; TOP = PAYLOAD[m].top;
  for (const x of MODES) document.getElementById('m-' + x).setAttribute('aria-pressed', String(x === m));
  document.getElementById('wtext').textContent = m === 'weighted'
    ? 'weighted by the square root of the number of distinct measurements behind each point, so a kind measured 30 different ways steers the line harder than one measured once. Models that share a measurement — a colour or detail variant of the same shape — count once between them, so a modular kit with sixteen wall pieces of one size carries the weight of one'
    : 'with every kind counting the same, however many measurements stand behind it';
  const keep = sel;
  drawFit(); render(); renderTop();
  show(DATA.some(d => d.kit === keep) ? keep : null);
}
for (const m of MODES) document.getElementById('m-' + m).addEventListener('click', () => load(m));

const pretty = id => id.split('-').map(s => s[0].toUpperCase() + s.slice(1)).join(' › ');
document.getElementById('ex3').innerHTML = DROPPED.map(k => \`<li><code>\${pretty(k)}</code></li>\`).join('');
document.getElementById('hi').innerHTML = HIGH_ROWS.map(k => {
  const row = SIZE_ROWS.find(r => r.kind === k);
  return \`<li><code>\${pretty(k).replace(/^(Obj|Env|Str) › /, '')}</code> — \${row.real} m high</li>\`;
}).join('');

const sz = document.getElementById('sz');
for (const r of SIZE_ROWS) {
  const d = document.createElement('div');
  d.innerHTML = \`<span>\${r.kind}</span> \${r.real} m\${r.high ? ' high' : ''}\${r.storeys ? ' <span class="muted">(no storeys tag)</span>' : ''}\`;
  sz.appendChild(d);
}

const TABS = ['curves', 'outliers', 'rules'];
function pick(name) {
  for (const t of TABS) {
    document.getElementById('tab-' + t).setAttribute('aria-selected', String(t === name));
    document.getElementById('panel-' + t).hidden = t !== name;
  }
}
for (const t of TABS) document.getElementById('tab-' + t).addEventListener('click', () => pick(t));

load('weighted');
</script>
</body>
</html>
`;

const out = process.argv[2] ?? join(ROOT, 'catalog', 'app', 'size-curves.html');
const index = readFileSync(join(ROOT, 'index.html'), 'utf8');
const meta = (name) => index.match(new RegExp(`<meta name="${name}" content="([^"]*)">`))?.[1] ?? '';
const version = meta('catalogus-versie');
writeFileSync(out, page
  .replace('<meta name="catalogus-versie" content="">', `<meta name="catalogus-versie" content="${version}">`)
  .replace('<meta name="catalogus-gebouwd" content="">', `<meta name="catalogus-gebouwd" content="${meta('catalogus-gebouwd')}">`)
  .replace('href="catalog.css"', `href="catalog.css?v=${version}"`));
const w = payload.weighted;
console.log(`${models.length} models · ${w.kits.length} kits · ref slope ${w.ref.slope} → ${out}`);
