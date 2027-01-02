import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (path) => JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
const fail = (what) => { throw new Error(`kinds: ${what}`); };

const kebab = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const segments = (text) => kebab(text).split('-').filter(Boolean);

const NODES = new Map();

const addNode = (node, parent) => {
  const { id } = node;
  if (typeof id !== 'string' || !id) fail('a kind has no id');
  if (NODES.has(id)) fail(`${id} appears twice`);
  const tail = parent ? (id.startsWith(`${parent.id}-`) ? id.slice(parent.id.length + 1) : null) : id;
  if (!tail || tail.includes('-')) fail(`${id} does not read as one segment under ${parent ? parent.id : 'the roots'}`);

  const self = { id, parent: parent?.id ?? null, depth: parent ? parent.depth + 1 : 1, children: [] };
  NODES.set(id, self);
  parent?.children.push(id);
  for (const child of node.children ?? []) addNode(child, self);
};

for (const root of read('lint/kinds.json').kinds) addNode(root, null);

const DISPLAY = read('catalog/data/kind-display.json');
for (const id of Object.keys(DISPLAY.kinds)) if (!NODES.has(id)) fail(`${id} has display data but is not a kind`);
for (const [id, { name }] of Object.entries(DISPLAY.kinds)) {
  if (name) NODES.get(id).name = name;
}

const SIZE_LIMITS = read('lint/variables.json').sizes;
const SIZE_NAMES = new Map(DISPLAY.sizes.map((size) => [size.id, size]));
for (const { id } of DISPLAY.sizes) {
  if (!SIZE_LIMITS.some((size) => size.id === id)) fail(`size ${id} has a name but no limit in lint/variables.json`);
}

export const SIZES = SIZE_LIMITS.map(({ id, limit }) => {
  const { name } = SIZE_NAMES.get(id) ?? fail(`size ${id} has no name in catalog/data/kind-display.json`);
  return { id, limit, name };
});
if (!SIZES.length) fail('no sizes');
if (SIZES.at(-1).limit !== null) fail('the largest size must be open-ended');
if (SIZES.slice(0, -1).some((size, i) => size.limit === null || (i && size.limit <= SIZES[i - 1].limit)))
  fail('size limits must rise, and only the largest may be open-ended');

export const sizeOf = (wdh) => (SIZES.find((size) => size.limit !== null && Math.max(...wdh) < size.limit) ?? SIZES.at(-1)).id;

const node = (id) => NODES.get(id) ?? fail(`${id} is not a kind`);

export const kindName = (id) => node(id).name ?? (([last]) => last[0].toUpperCase() + last.slice(1))([id.split('-').at(-1)]);
export const kindParent = (id) => node(id).parent;
export const kindChildren = (id) => node(id).children;
export const kindIs = (id, ancestor) => id === ancestor || Boolean(id?.startsWith(`${ancestor}-`));
export const kindAncestors = (id) => {
  const out = [];
  for (let p = kindParent(id); p; p = kindParent(p)) out.push(p);
  return out;
};

export const readKindTree = () => new Set(NODES.keys());
