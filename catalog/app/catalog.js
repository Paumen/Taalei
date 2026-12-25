import { renderTagEditor, effectiveKind, onChange as onTagEdit } from './tag-edits.js?v=0a156d5aff';
import {
  layoutChips, chipName, keysWithState as keysWith,
  buildColorBar, buildChipRow as chipRow, syncSubtypes as syncChipStates, clearStates,
} from './chiprij.js?v=bd813a7d96';
import { colorSwatches, setBands } from './color-edits.js?v=43fc268f0a';
import { renderCommentBox, hasComment, onChange as onComment } from './comments.js?v=a9f95e53dd';
import { isFlagged, setFlag, onChange as onFlag } from './flags.js?v=2fe8c512a7';
import { mountExtractBar, setPageParts } from './extract.js?v=1ae454a39d';
import { kindIcon } from './kind-icons.js?v=7351ae6792';
import { stamped, withHash } from './stamps.js?v=04e3ee3113';
import {
  number, unit, dimensions, longest, kindParent, kindChain, rootRank, setKindOrder,
  SIZE_CLASSES, LINT_LEVELS, LINT_CHECKS, lintLevels, lintChecks, lintText, TAG_TYPES,
  withParents as withParentsIn, collectColors, hydrate, WORKFILES, modelUrl, foldVariants as foldVariantsBy,
  span, glyph, flatMode, setLighting, wireMode, setWire, attachViewer, watchViewers,
  makeSelection, choiceChip as makeChoiceChip, copyPathsOnClick, readStore, writeStore,
} from './shared.js?v=edd6e6cbc6';
import './bouwstempel.js?v=5f56008154';

const KIT_COLORS = {
  'survival-kit': '#6cb588',
  'pirate-kit': '#474a58',
  'modular-cave-kit': '#8a5d4b',
  'mini-forest': '#3da679',
  'fantasy-town-kit': '#995a41',
  'platformer-kit': '#ffb349',
  'onderwater-kit': '#2fa39b',
  'modulair-terrein': '#4f7a3a',
  props: '#b7946e',
  rocks: '#8a91ae',
};

const THUMB_PATH = 'catalog/build/thumbs';

const thumbs = new Map();
const sheets = new Map();

const HEAVY_FROM = 5000;
const NEAR = 1500;

const loadViewer = () => import('./vendor/model-viewer.min.js');

const sizeClass = (model) => ({
  ...(SIZE_CLASSES.find((k) => k.id === model.size) ?? SIZE_CLASSES.at(-1)),
  longest: longest(model),
});

const panel = document.querySelector('#paneel');
const emptyMessage = document.querySelector('#leeg');
const summary = document.querySelector('#samenvatting');
const detail = document.querySelector('#detail');

const cards = [];
const sections = [];

let grouping = 'kind';
let kindDepth = 0;
let maxDepth = 1;
let sorting = 'name';
let direction = 'asc';

const selection = makeSelection(() => updateSelection());
const { chosen: chosenPaths, cardsPerPath, set: setSelection } = selection;
const familyPerPath = new Map();

let lastChoice = null;
let selectMode = false;
let filtersOpen = false;
let swipe = null;
let refreshExtract = () => {};
let commentDirty = false;
let flaggedOnly = false;
let hideRecolours = false;
let activeId = '';

const colorState = new Map();
let colorNames = new Map();
const sizeState = new Map();
const HIDDEN_AT_START = 'specials';
const kindState = new Map([[HIDDEN_AT_START, 'not']]);

const tagState = new Map();
const lintState = new Map();
const checkState = new Map();

const chipButtons = [];

let catalog = null;
let totals = { models: 0, kits: 0 };

const observer = watchViewers();

const thumbSrc = (box) => {
  const sheet = sheets.get(box.dataset.thumb);
  return withHash(`${THUMB_PATH}/${box.dataset.thumb}${flatMode.on ? '.flat' : ''}.webp`, flatMode.on ? sheet.f : sheet.v);
};

function showThumb(box, at) {
  const { cols } = sheets.get(box.dataset.thumb);
  const image = document.createElement('img');
  image.className = 'sprite';
  image.src = thumbSrc(box);
  image.alt = box.dataset.alt;
  image.loading = 'lazy';
  image.decoding = 'async';
  image.style.setProperty('--cols', cols);
  image.style.setProperty('--col', at % cols);
  image.style.setProperty('--row', Math.floor(at / cols));
  box.replaceChildren(image);
}

function makeItem(model, variants) {
  const family = [model, ...variants];
  const item = { model, family, path: model.path, paths: family.map((m) => m.path) };
  familyPerPath.set(item.path, item.paths);
  cards.push(item);
  const siblings = cardsPerPath.get(item.path);
  if (siblings) siblings.push(item);
  else cardsPerPath.set(item.path, [item]);
  return item;
}

function makeCard(item) {
  const { model, family, paths: familyPaths } = item;
  const variants = family.slice(1);
  const kit = register.kits.get(model.group);

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'kaart';
  card.title = model.name;
  card.style.setProperty('--merk-kleur', KIT_COLORS[model.group] ?? 'currentColor');

  const box = document.createElement('div');
  box.className = 'kaart-viewer';
  box.dataset.src = modelUrl(model);
  box.dataset.alt = `3D model ${model.name} from ${kit?.name ?? model.group}`;
  const thumb = thumbs.get(model.id);
  if (thumb) {
    box.dataset.thumb = thumb.kind;
    box.dataset.at = thumb.at;
    showThumb(box, thumb.at);
  }

  const glyphs = span('kaart-glyfen');
  if (model.anim?.length) {
    glyphs.append(glyph('animatie', '▶', `${model.anim.length} animation${model.anim.length > 1 ? 's' : ''} — playable in the model panel`));
  }
  if (lintLevels(model).includes('error')) {
    glyphs.append(glyph('lint-fout', '⚠',
      model.lint.filter((l) => l.level === 'error').map(lintText).join('\n')));
  }
  if (isFlagged(model.id)) {
    glyphs.append(glyph('vlag', '⚑', 'Flagged — unflag it in the model panel'));
  }
  if (hasComment(model)) {
    glyphs.append(glyph('opmerking', '✎', 'Carries a comment — read it in the model panel'));
  }
  const recolours = variants.filter((v) => v.recolourOf).length + (model.recolourOf ? 1 : 0);
  const shapes = variants.length + 1 - recolours;
  if (shapes > 1) {
    glyphs.append(glyph('variant', String(shapes),
      `${shapes} variants of the same model — viewable in the model panel`));
  }
  if (recolours) {
    glyphs.append(glyph('variant', `◑${recolours}`,
      `${recolours} colour version${recolours > 1 ? 's' : ''} of the same shape — viewable in the model panel`));
  }

  card.append(box, glyphs);

  card.addEventListener('click', () => {
    if (selectMode) setSelection(familyPaths, !chosenPaths.has(model.path));
    else showDetail(model);
  });

  const pick = document.createElement('label');
  pick.className = 'kaart-kies';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = chosenPaths.has(model.path);
  checkbox.setAttribute('aria-label', `Select ${model.name}`);
  pick.append(checkbox);

  const holder = document.createElement('div');
  holder.className = 'kaart-houder';
  holder.append(card, pick);

  Object.assign(item, { element: holder, checkbox, box });

  checkbox.addEventListener('click', (e) => {
    if (e.shiftKey && lastChoice && lastChoice !== item) pickRange(item, checkbox.checked);
    else setSelection(familyPaths, checkbox.checked);
    lastChoice = item;
  });

  holder.dataset.pad = model.path;
  if (!thumb || wireMode.on) {
    loadViewer();
    observer.observe(box);
  }

  if (item.run !== undefined) {
    holder.style.setProperty('--soort-lijn', item.run % 2 ? 'var(--raster-zwaar)' : 'var(--raster-fijn)');
    if (item.label) {
      holder.dataset.begin = '';
      holder.append(kindLabel(item.label.name, item.label.cards));
    }
  }
}

const madeBoxes = () => cards.filter((item) => item.box).map((item) => item.box);

function cardUnder(x, y) {
  return document.elementFromPoint(x, y)?.closest('.kaart-houder[data-pad]');
}

panel.addEventListener('pointerdown', (e) => {
  if (!selectMode || e.button !== 0) return;
  if (e.target.closest('.kaart-kies, .soort-label')) return;
  const holder = e.target.closest('.kaart-houder[data-pad]');
  if (!holder) return;
  const path = holder.dataset.pad;
  swipe = { on: !chosenPaths.has(path), done: new Set([path]) };
  setSelection(familyPerPath.get(path) ?? [path], swipe.on);
  lastChoice = cardsPerPath.get(path)?.[0] ?? lastChoice;
  panel.setPointerCapture(e.pointerId);
});

panel.addEventListener('pointermove', (e) => {
  if (!swipe) return;
  const holder = cardUnder(e.clientX, e.clientY);
  if (!holder || swipe.done.has(holder.dataset.pad)) return;
  swipe.done.add(holder.dataset.pad);
  setSelection(familyPerPath.get(holder.dataset.pad) ?? [holder.dataset.pad], swipe.on);
});

for (const name of ['pointerup', 'pointercancel']) {
  panel.addEventListener(name, () => { swipe = null; });
}

function makeSection({ id, type, title, count, color, hint, source, icon }) {
  const section = document.createElement('section');
  section.className = 'sectie';
  section.id = id;
  section.dataset.soort = type;
  if (color) section.style.setProperty('--sectie-kleur', color);

  const head = document.createElement('div');
  head.className = 'sectie-kop';

  const titleEl = document.createElement('h2');
  titleEl.textContent = title;
  if (icon) titleEl.insertAdjacentHTML('afterbegin', icon);

  const countEl = document.createElement('span');
  countEl.className = 'aantal';
  countEl.textContent = number.format(count);

  head.append(titleEl, countEl);

  if (hint) {
    const p = document.createElement('p');
    p.className = 'uitleg';
    p.textContent = hint;
    head.append(p);
  }

  if (source) {
    const link = document.createElement('a');
    link.className = 'bron';
    link.href = source.href;
    link.textContent = source.text;
    link.rel = 'noopener';
    head.append(link);
  }

  const all = document.createElement('button');
  all.type = 'button';
  all.className = 'sectie-alles';
  all.textContent = 'Select all';
  all.addEventListener('click', () => {
    const own = sections.find((s) => s.element === section);
    if (!own) return;
    const on = !own.cards.every((k) => chosenPaths.has(k.path));
    setSelection(own.cards.flatMap((k) => k.paths), on);
  });
  head.append(all);

  const grid = document.createElement('div');
  grid.className = 'rooster windowed';
  section.append(head, grid);
  return { section, grid, countEl };
}

const SORTS = {
  name: { first: 'asc', asc: 'A to Z', desc: 'Z to A' },
  size: { of: longest, asc: 'smallest first', desc: 'largest first' },
  tris: { of: (m) => m.tris },
  tpu: { of: (m) => m.tpu },
  bytes: { of: (m) => m.bytes, asc: 'smallest first', desc: 'largest first' },
  vtx: { of: (m) => m.vtx },
  facet: { of: (m) => m.avgTri, asc: 'finest first', desc: 'biggest first' },
  edge: { of: (m) => m.minEdge, first: 'asc', asc: 'shortest first', desc: 'longest first' },
  angle: { of: (m) => m.anglePct },
  thick: { of: (m) => m.thickRel, first: 'asc', asc: 'thinnest first', desc: 'chunkiest first' },
  bands: { of: (m) => m.bands },
  mats: { of: (m) => m.mat },
  grid: { of: (m) => Number(Boolean(m.gridMod)), first: 'asc', asc: 'off-grid first', desc: 'on-grid first' },
  ground: { of: (m) => Number(Boolean(m.grounded)), first: 'asc', asc: 'not grounded first', desc: 'grounded first' },
  center: { of: (m) => Number(Boolean(m.centered)), first: 'asc', asc: 'off-center first', desc: 'centered first' },
};

const byName = (a, b) => a.name.localeCompare(b.name, 'en') || a.group.localeCompare(b.group) || a.kit.localeCompare(b.kit);

function sortOrder() {
  const sign = direction === 'desc' ? -1 : 1;
  if (sorting === 'name') {
    const rank = subtypeRank();
    return (a, b) => (rank && rank(a) !== rank(b) ? rank(a) - rank(b) : 0)
      || (grouping === 'kind' ? (a.kind ?? '~').localeCompare(b.kind ?? '~') : 0)
      || sign * byName(a, b);
  }
  const { of } = SORTS[sorting];
  return (a, b) => {
    const x = of(a);
    const y = of(b);
    const noX = !Number.isFinite(x);
    const noY = !Number.isFinite(y);
    if (noX || noY) return noX - noY || byName(a, b);
    return sign * (x - y) || byName(a, b);
  };
}

const WITHOUT = '_zonder';

const KIND_SPLIT_OVER = 48;

function kindSections(models, depth, splitOver = 0) {
  const bucket = new Map();
  const perNode = new Map();
  const cutOf = new Map();
  for (const model of models) {
    const chain = model.kind ? kindChain(model.kind) : [];
    for (const id of chain) perNode.set(id, (perNode.get(id) ?? 0) + 1);
    const key = chain[Math.min(depth, chain.length) - 1] ?? WITHOUT;
    if (!bucket.has(key)) bucket.set(key, []);
    bucket.get(key).push(model);
  }
  for (let split = Boolean(splitOver); split; ) {
    split = false;
    for (const [key, group] of [...bucket]) {
      const cut = cutOf.get(key) ?? depth;
      if (key === WITHOUT || group.length <= splitOver) continue;
      if (!group.some((m) => kindChain(m.kind).length > cut)) continue;
      bucket.delete(key);
      for (const model of group) {
        const chain = kindChain(model.kind);
        const deeper = chain[Math.min(cut + 1, chain.length) - 1];
        if (!bucket.has(deeper)) bucket.set(deeper, []);
        bucket.get(deeper).push(model);
        cutOf.set(deeper, cut + 1);
      }
      split = true;
    }
  }
  const branches = new Set([...bucket.keys()].flatMap((id) => (id === WITHOUT ? [] : kindChain(id).slice(0, -1))));
  const rank = (id) => {
    if (id === WITHOUT) return [99];
    const chain = kindChain(id);
    const levels = chain.slice(1).flatMap((k, i) => [i && branches.has(k) ? 1 : 0, perNode.get(k) ?? 0, k]);
    return [rootRank(id), ...levels, chain.length > 1 ? -Infinity : Infinity];
  };
  const compare = (a, b) => {
    const ra = rank(a), rb = rank(b);
    const at = ra.findIndex((v, i) => v !== rb[i]);
    if (at < 0) return 0;
    return ra[at] < rb[at] ? -1 : 1;
  };
  return [...bucket.keys()].sort(compare).map((id) => ({
    id, title: kindTitle(id), color: kindColor(id), models: bucket.get(id),
  }));
}

function kindTitle(id) {
  if (id === WITHOUT) return 'No kind';
  const chain = kindChain(id);
  const names = chain.map((k) => register.kinds.get(k)?.name ?? k);
  return chain.length === 1 ? names[0] : names.slice(1).join(' › ');
}

function kindColor(id) {
  if (id === WITHOUT) return null;
  for (const k of [...kindChain(id)].reverse()) {
    const c = register.kinds.get(k)?.color;
    if (c) return c;
  }
  return null;
}

function kindPanels(parts) {
  const panels = new Map();
  for (const part of parts) {
    const chain = part.id === WITHOUT ? [] : kindChain(part.id);
    const id = part.id === WITHOUT ? WITHOUT : chain[Math.min(1, chain.length - 1)];
    if (!panels.has(id)) panels.set(id, { id, title: kindTitle(id), color: kindColor(id), kinds: [] });
    const below = chain.slice(chain.indexOf(id) + 1).map((k) => register.kinds.get(k)?.name ?? k);
    const name = part.id === WITHOUT ? 'No kind' : below.join(' › ') || register.kinds.get(id)?.name || id;
    panels.get(id).kinds.push({ name, models: part.models, parent: part.id === WITHOUT ? '' : kindParent(part.id) });
  }
  return [...panels.values()];
}

function placeKinds(items, cols) {
  const runs = [];
  for (const item of items) {
    if (runs.at(-1)?.kind !== item.run) runs.push({ kind: item.run, parent: item.parent, cells: [] });
    runs.at(-1).cells.push(item);
  }
  const at = new Map();
  const placed = [];
  let x = 0;
  let y = 0;
  while (runs.length) {
    let pick = 0;
    if (x > 0 && runs[0].cells.length > cols - x) {
      const other = runs.findIndex((run) => run.parent !== runs[0].parent);
      const peers = other < 0 ? runs : runs.slice(0, other);
      pick = peers.reduce((best, run, i) =>
        run.cells.length <= cols - x && run.cells.length > (runs[best]?.cells.length ?? 0) ? i : best, -1);
      if (pick < 0) pick = 0;
      if (runs[pick].cells.length > cols - x) { x = 0; y++; }
    }
    const [run] = runs.splice(pick, 1);
    run.cells[0].labelWidth = `calc(${Math.min(run.cells.length, cols - x) * 100}% - 10px)`;
    for (const item of run.cells) {
      Object.assign(item, { x, y });
      at.set(`${x},${y}`, run.kind);
      placed.push(item);
      if (++x === cols) { x = 0; y++; }
    }
  }
  for (const item of placed) {
    const above = (cx) => at.get(`${cx},${item.y - 1}`) !== item.run;
    item.top = above(item.x);
    item.end = item.top && !(at.get(`${item.x + 1},${item.y}`) === item.run && above(item.x + 1));
  }
  return placed;
}

function placeCard(item) {
  if (!item.element) makeCard(item);
  const { element } = item;
  element.style.gridArea = `${item.y + 1} / ${item.x + 1}`;
  if (item.run === undefined) return element;
  element.toggleAttribute('data-kop', item.top);
  element.toggleAttribute('data-eind', item.end);
  if (item.label) element.querySelector('.soort-label').style.maxWidth = item.labelWidth;
  return element;
}

const narrow = matchMedia('(max-width: 560px)');
let panelWidth = panel.clientWidth;
let pitch = 0;

function layoutCards() {
  if (!sections.length) return;
  const perRow = Number(document.body.style.getPropertyValue('--per-rij')) || 0;
  panel.style.setProperty('--kolommen', perRow || Math.max(1, Math.floor((panelWidth - 12) / (narrow.matches ? 76 : 112))));
  panel.style.minHeight = `${panel.offsetHeight}px`;

  for (const section of sections) {
    section.grid.replaceChildren();
    section.grid.style.gridAutoRows = '';
    section.grid.style.height = '';
    section.shown = new Map();
    section.backing = document.createElement('div');
    section.backing.className = 'backing';
    section.grid.append(section.backing);
    section.from = section.to = null;
  }
  const [{ grid: sample, cards: [first] }] = sections;
  if (!first.element) makeCard(first);
  first.element.style.gridArea = '';
  sample.append(first.element);
  const style = getComputedStyle(sample);
  const cols = style.gridTemplateColumns.split(' ').length;
  const gap = parseFloat(style.rowGap);
  const height = first.element.getBoundingClientRect().height;
  const card = first.element.querySelector('.kaart');
  const cell = {
    '--cell-w': first.element.getBoundingClientRect().width + (parseFloat(style.columnGap) || 0),
    '--cell-h': height + gap,
    '--card-x': card.offsetLeft,
    '--card-y': card.offsetTop,
    '--card-w': card.offsetWidth,
    '--card-h': card.offsetHeight,
  };
  first.element.remove();
  for (const [name, value] of Object.entries(cell)) panel.style.setProperty(name, `${value}px`);
  pitch = height + gap;

  for (const section of sections) {
    const placed = section.byKind
      ? placeKinds(section.cards, cols)
      : section.cards.map((item, i) => Object.assign(item, { x: i % cols, y: Math.floor(i / cols) }));
    section.rows = [];
    for (const item of placed) (section.rows[item.y] ??= []).push(item);
    section.grid.style.gridAutoRows = `${height}px`;
    section.grid.style.height = `${section.rows.length * pitch - gap}px`;
  }
  panel.style.minHeight = '';
  showNear();
}

function showNear() {
  const tops = sections.map((section) => section.grid.getBoundingClientRect().top);
  sections.forEach((section, i) => {
    const { grid, rows, shown, backing } = section;
    const from = Math.max(0, Math.floor((-NEAR - tops[i]) / pitch));
    const to = Math.min(rows.length - 1, Math.floor((innerHeight + NEAR - tops[i]) / pitch));
    for (const [y, row] of shown) {
      if (y >= from && y <= to) continue;
      if (row.some((item) => item.element.contains(document.activeElement))) continue;
      for (const item of row) item.element.remove();
      shown.delete(y);
    }
    const lowest = Math.min(...shown.keys());
    const before = [];
    const after = [];
    for (let y = from; y <= to; y++) {
      if (shown.has(y)) continue;
      shown.set(y, rows[y]);
      (y < lowest ? before : after).push(...rows[y].map(placeCard));
    }
    if (before.length) backing.after(...before);
    if (after.length) grid.append(...after);
    if (section.from === from && section.to === to) return;
    Object.assign(section, { from, to });
    backing.style.top = `${from * pitch}px`;
    backing.style.height = `${Math.max(0, to + 1 - from) * pitch}px`;
  });
}

addEventListener('scroll', showNear, { passive: true });
addEventListener('resize', showNear);

new ResizeObserver(([entry]) => {
  if (entry.contentRect.width === panelWidth) return;
  panelWidth = entry.contentRect.width;
  layoutCards();
}).observe(panel);

function sectionsFor(models) {
  const inView = models;

  const sourceFor = (url) =>
    url ? { href: url, text: `${new URL(url).host.replace(/^www\./, '')} ↗` } : null;

  const perKey = (keys, order) => {
    const bucket = new Map(order.map((v) => [v.id, []]));
    for (const model of inView) {
      for (const key of keys(model)) {
        if (!bucket.has(key)) bucket.set(key, []);
        bucket.get(key).push(model);
      }
    }
    return order
      .map((v) => ({ ...v, models: bucket.get(v.id) ?? [] }))
      .filter((v) => v.models.length);
  };

  const type = grouping;

  if (type === 'geen') {
    return inView.length ? [{ id: 'alles', title: 'All models', models: inView }] : [];
  }

  if (type === 'kit') {
    return perKey(
      (m) => [m.group],
      catalog.kits.map((k) => ({
        id: k.slug,
        title: k.name,
        color: KIT_COLORS[k.slug],
        hint: k.note,
        source: sourceFor(k.url),
      })),
    );
  }

  if (type === 'kind') return kindSections(inView, kindDepth || 2, kindDepth ? 0 : KIND_SPLIT_OVER);

  if (type === 'lint') {
    return perKey(
      (m) => (lintLevels(m).length ? lintLevels(m) : [WITHOUT]),
      [...LINT_LEVELS.map((k) => ({ id: k.id, title: k.name, hint: k.hint })), { id: WITHOUT, title: 'Clean' }],
    );
  }

  if (type === 'tag') {
    const own = catalog.tags;
    const ids = new Set(own.map((t) => t.id));
    return perKey(
      (m) => {
        const hit = (m.tags ?? []).filter((id) => ids.has(id));
        return hit.length ? hit : [WITHOUT];
      },
      [
        ...own.map((t) => ({ id: t.id, title: t.name, hint: t.description })),
        { id: WITHOUT, title: 'No tag' },
      ],
    );
  }

  return perKey(
    (m) => [m.size],
    SIZE_CLASSES.map((k) => ({ id: k.id, title: k.short, hint: k.hint })),
  );
}

let variantMain = new Map();

const foldVariants = (models) => foldVariantsBy(models, variantMain);

function subtypeRank() {
  const ranked = new Map();
  for (const [id, state] of tagState) {
    if (state !== 'only') continue;
    for (const child of childrenOf.get(id) ?? []) ranked.set(child, ranked.size);
  }
  if (!ranked.size) return null;
  return (model) => {
    let best = Infinity;
    for (const id of model.tags ?? []) {
      const rank = ranked.get(id);
      if (rank !== undefined && rank < best) best = rank;
    }
    return best;
  };
}

function buildPanel() {
  observer.disconnect();
  cards.length = 0;
  sections.length = 0;
  cardsPerPath.clear();
  lastChoice = null;
  panel.replaceChildren();

  const order = sortOrder();

  const parts = sectionsFor(catalog.models.filter(modelFilter));
  const byKind = grouping === 'kind';
  const blocks = byKind ? kindPanels(parts) : parts.map((part) => ({ ...part, kinds: [{ models: part.models }] }));

  for (const block of blocks) {
    const { section, grid, countEl } = makeSection({
      id: `${grouping}-${block.id}`,
      type: grouping,
      title: block.title,
      count: 0,
      color: block.color,
      hint: block.hint,
      source: block.source,
      icon: byKind ? kindIcon(block.id) : '',
    });
    section.classList.toggle('paneel', byKind);
    grid.classList.toggle('soorten', byKind);

    const own = [];
    block.kinds.forEach((kind, k) => {
      const kindCards = foldVariants([...kind.models].sort(order))
        .map(({ model, variants }) => makeItem(model, variants));
      if (byKind) {
        for (const item of kindCards) Object.assign(item, { run: k, parent: kind.parent });
        kindCards[0].label = { name: kind.name, cards: kindCards };
      }
      own.push(...kindCards);
    });
    panel.append(section);
    sections.push({ element: section, grid, byKind, cards: own, countEl });
  }
}

function kindLabel(name, kindCards) {
  const label = span('soort-label');
  label.append(span('soort-naam', name));
  const all = document.createElement('button');
  all.type = 'button';
  all.className = 'soort-alles';
  all.textContent = number.format(kindCards.length);
  all.title = `Select all ${name}`;
  all.addEventListener('click', () => {
    const on = !kindCards.every((k) => chosenPaths.has(k.path));
    setSelection(kindCards.flatMap((k) => k.paths), on);
  });
  label.append(all);
  return label;
}

const detailViewer = document.querySelector('#detail-viewer');
const detailCopy = document.querySelector('#detail-kopieer');
const detailAnimation = document.querySelector('#detail-animatie');
const detailAnimationChoice = document.querySelector('#detail-animatie-keuze');
const detailVariant = document.querySelector('#detail-variant');
const detailVariantChoice = document.querySelector('#detail-variant-keuze');
const detailColour = document.querySelector('#detail-colour');
const detailColourChoice = document.querySelector('#detail-colour-choice');
let activePath = '';
const register = { models: new Map(), kits: new Map(), kinds: new Map(), variants: new Map(), tags: new Map() };

const parentOf = new Map();
const childrenOf = new Map();
const withParents = (ids) => withParentsIn(ids, parentOf);

const marked = (model, field, text) =>
  span((model.mark ?? []).includes(field) ? 'feit-fout' : '', text);

function placing(model) {
  const box = span('');
  box.append(
    marked(model, null, model.gridMod ? '✓' : '—'),
    ' / ',
    marked(model, 'grounded', model.grounded ? '✓' : '—'),
    ' / ',
    marked(model, 'centered', model.centered ? '✓' : '—'),
  );
  return box;
}

function fillFacts(lines) {
  const data = document.querySelector('#detail-gegevens');
  data.replaceChildren();
  for (const facts of lines) {
    const line = document.createElement('div');
    line.className = 'feitrij';
    for (const { kop, vol, waarde, element } of facts) {
      const name = document.createElement('dt');
      name.textContent = kop;
      if (vol) name.title = vol;
      const valueEl = document.createElement('dd');
      if (element) valueEl.append(element);
      else valueEl.textContent = waarde;
      line.append(name, valueEl);
    }
    data.append(line);
  }
}

async function showFacts(model) {
  const box = document.querySelector('#detail-gegevens');
  if (!factsReady) box.replaceChildren();
  try {
    await loadFacts();
  } catch (error) {
    if (activeId === model.id) box.textContent = `Could not load the measurements: ${error.message}`;
    return;
  }
  if (activeId !== model.id) return;
  const size = sizeClass(model);
  const lines = [
    [
      { kop: 'Size', vol: 'Size (w × d × h)', waarde: dimensions(model.wdh) },
      {
        kop: 'Class',
        vol: 'Size class',
        element: glyph('maat', size.sign, `${size.hint} (longest axis ${size.longest.toFixed(2)})`),
      },
    ],
    [
      {
        kop: 'Tris',
        vol: 'Triangles',
        waarde: `${number.format(model.tris)}${model.tris >= HEAVY_FROM ? ' (heavy)' : ''}`,
      },
      {
        kop: '/ unit',
        vol: 'Triangles per unit',
        waarde: Number.isFinite(model.tpu) ? number.format(model.tpu) : '—',
      },
    ],
    [
      { kop: 'Calls', vol: 'Draw calls', waarde: model.calls === undefined ? '—' : number.format(model.calls) },
      { kop: 'Mats', vol: 'Materials', waarde: number.format(model.mat) },
      {
        kop: 'Bands',
        vol: 'Colour bands the model uses — the clear glass is a material, not a band',
        waarde: model.bands === undefined ? '—' : number.format(model.bands),
      },
    ],
    [
      { kop: 'Verts', vol: 'Vertices', waarde: number.format(model.vtx) },
      { kop: '/ tri', vol: 'Vertices per triangle', waarde: model.vpt === undefined ? '—' : unit.format(model.vpt) },
      { kop: 'Pieces', vol: 'Mesh islands: bits of geometry not joined to the rest', waarde: model.pieces === undefined ? '—' : number.format(model.pieces) },
      { kop: 'Min edge', waarde: `${(model.minEdge * 100).toFixed(1)} cm` },
      { kop: 'Avg facet', vol: 'Average facet', waarde: `${(model.avgTri * 10000).toFixed(1)} cm²` },
      { kop: 'On-angle', vol: 'On-angle facets', waarde: `${model.anglePct}%` },
      {
        kop: 'Thick',
        vol: 'Mean depth of the visible solid over the middle extent, then against the kind median',
        waarde: model.thick === undefined ? '—' : `${unit.format(model.thick)}${model.thickRel === undefined ? '' : ` · ${unit.format(model.thickRel)}×`}`,
      },
    ],
    [
      {
        kop: 'Colours',
        vol: 'Colour bands the model uses — tap a band to mark it partly wrong, then wrong',
        waarde: '—',
        element: colorSwatches(model),
      },
      {
        kop: 'Grid/gnd/ctr',
        vol: 'Grid-modular / grounded / centered',
        element: placing(model),
      },
    ],
  ];
  fillFacts(lines);
}

function showDetail(model) {
  loadViewer();
  const kit = register.kits.get(model.group);
  activePath = model.path;
  activeId = model.id;
  showFlag();
  document.querySelector('#detail-naam').textContent = model.name;
  document.querySelector('#detail-herkomst').textContent = kit?.name ?? model.group;

  showFacts(model);

  const download = document.querySelector('#detail-download');
  download.href = modelUrl(model);
  download.setAttribute('download', `${model.name}.glb`);

  const viewer = document.createElement('model-viewer');
  viewer.src = modelUrl(model);
  viewer.alt = `3D model ${model.name}`;
  viewer.setAttribute('camera-controls', '');
  viewer.setAttribute('camera-orbit', '35deg 68deg auto');
  viewer.setAttribute('shadow-softness', '0.9');
  setLighting(viewer, '0.7');
  setWire(viewer);

  const clips = model.anim ?? [];
  viewer.setAttribute('auto-rotate', '');
  viewer.setAttribute('rotation-per-second', '18deg');
  // the distance model-viewer frames the model at, kept so a later orbit can be read
  // as a zoom factor rather than a bare number of metres
  viewer.addEventListener('load', () => {
    const orbit = viewer.getCameraOrbit?.();
    if (orbit) viewer.dataset.framedRadius = String(orbit.radius);
  }, { once: true });
  // auto-rotate picks up again a few seconds after a drag ends, so the camera at the
  // moment a note is saved is wherever the spin reached. Keep the last one the reader
  // actually drove instead.
  viewer.addEventListener('camera-change', (e) => {
    if (e.detail?.source !== 'user-interaction') return;
    const orbit = viewer.getCameraOrbit?.();
    if (!orbit) return;
    viewer.dataset.lastLook = [orbit.theta, orbit.phi, orbit.radius].join(' ');
    showViewHint?.();
  });

  detailAnimation.hidden = clips.length === 0;
  detailAnimationChoice.replaceChildren(
    ...[[OFF, 'off'], ...clips.map((name) => [name, name])].map(([value, text]) =>
      choiceChip(text, value === OFF, () => setAnimation(value), detailAnimationChoice),
    ),
  );

  const hit = modelFilter;
  const members = (register.variants.get(model.variant) ?? [])
    .map((id) => register.models.get(id))
    .filter((v) => v && (v.id === model.id || hit(v)));
  const baseId = model.recolourOf ?? model.id;
  const shapes = members.filter((v) => !v.recolourOf);
  const colours = members.filter((v) => v.id === baseId || v.recolourOf === baseId);
  const chipsFor = (list, chosenId, parent) =>
    list.map((v) =>
      choiceChip(v.kit === model.kit ? v.name : `${v.name} (${v.kit})`, v.id === chosenId, () => showDetail(v), parent, v.path));
  detailVariant.hidden = shapes.length < 2;
  detailVariantChoice.replaceChildren(...chipsFor(shapes, baseId, detailVariantChoice));
  detailColour.hidden = colours.length < 2;
  detailColourChoice.replaceChildren(...chipsFor(colours, model.id, detailColourChoice));

  detailViewer.replaceChildren(viewer);

  const lintBlock = document.querySelector('#detail-lint');
  const lintList = document.querySelector('#detail-lint-lijst');
  lintBlock.hidden = !model.lint?.length;
  lintList.replaceChildren(...(model.lint ?? []).map((f) => {
    const row = document.createElement('li');
    row.className = `lintregel lint-${f.level}`;
    row.textContent = lintText(f);
    return row;
  }));

  renderTagEditor(document.querySelector('#detail-tags'), model, register.tags);
  ({ showView: showViewHint } = renderCommentBox(document.querySelector('#detail-opmerking'), model, { readView: panelView }));

  detail.showModal();
  updateSelection();
}

const OFF = '';

const choiceChip = (text, active, action, container, path) =>
  makeChoiceChip(text, active, action, container, path, selection);

// What the panel is showing, in the terms tools/renders/render.mjs takes. model-viewer
// counts phi down from straight up and render.mjs counts elevation up from the
// horizon, so one is ninety degrees minus the other; azimuth already agrees.
// framedRadius is the distance model-viewer chose when the model loaded, so the ratio
// against it is how far the view has been zoomed in since. It is not render.mjs's
// --fit: model-viewer frames the bounding sphere and render.mjs frames the silhouette,
// and how far those two differ depends on the model and the angle. zoom says whether
// a note was written on a detail or on the whole model; the framing is set by eye.
let showViewHint = null;
function panelView() {
  const viewer = detailViewer.querySelector('model-viewer');
  if (!viewer?.getCameraOrbit) return null;
  let orbit;
  const driven = viewer.dataset.lastLook?.split(' ').map(Number);
  if (driven?.length === 3 && driven.every(Number.isFinite)) {
    orbit = { theta: driven[0], phi: driven[1], radius: driven[2] };
  } else {
    try {
      orbit = viewer.getCameraOrbit();
    } catch {
      return null;
    }
  }
  if (!orbit) return null;
  const degrees = (radians) => (radians * 180) / Math.PI;
  const az = Math.round(((degrees(orbit.theta) % 360) + 360) % 360);
  // straight up or straight down leaves render.mjs no way to tell which way round the
  // picture goes, and it drops the azimuth. A tenth of a degree off keeps both.
  const el = Math.min(89.9, Math.max(-89.9, Math.round(90 - degrees(orbit.phi))));
  const framed = Number(viewer.dataset.framedRadius);
  const zoom = framed > 0 && orbit.radius > 0 ? framed / orbit.radius : null;
  return {
    view: `${az}/${el}`,
    ...(zoom ? { zoom: Math.round(zoom * 100) / 100 } : {}),
    orbit: `${az}deg ${Math.round(degrees(orbit.phi))}deg ${orbit.radius.toFixed(3)}m`,
    fov: Math.round(viewer.getFieldOfView?.() ?? 0),
  };
}

async function setAnimation(clip) {
  await loadViewer();
  const viewer = detailViewer.querySelector('model-viewer');
  if (!viewer) return;
  if (clip === OFF) {
    viewer.pause();
    viewer.removeAttribute('animation-name');
    viewer.setAttribute('auto-rotate', '');
  } else {
    viewer.removeAttribute('auto-rotate');
    viewer.setAttribute('animation-name', clip);
    viewer.play();
  }
}

detail.addEventListener('close', () => {
  detailViewer.replaceChildren();
  if (!commentDirty) return;
  commentDirty = false;
  refresh();
});

const detailFlag = document.querySelector('#detail-vlag');

function showFlag() {
  const on = isFlagged(activeId);
  detailFlag.textContent = on ? 'Unflag' : 'Flag';
  detailFlag.setAttribute('aria-pressed', String(on));
}

detailFlag.addEventListener('click', () => setFlag(activeId, !isFlagged(activeId)));

onFlag(() => {
  if (detail.open) {
    showFlag();
    commentDirty = true;
  } else refresh();
});

onComment(() => {
  refreshExtract();
  if (detail.open) commentDirty = true;
  else refresh();
});
document.querySelector('#detail-sluit').addEventListener('click', () => detail.close());
detail.addEventListener('click', (e) => { if (e.target === detail) detail.close(); });

detailCopy.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(activePath);
    detailCopy.textContent = 'Copied';
  } catch {
    detailCopy.textContent = activePath;
  }
  setTimeout(() => { detailCopy.textContent = 'Copy path'; }, 1600);
});

const selectionBar = document.querySelector('#selectiebalk');
const selectionCount = document.querySelector('#selectiebalk-telling');
const selectionCopy = document.querySelector('#selectie-kopieer');
const detailSelect = document.querySelector('#detail-selecteer');

function pickRange(to, on) {
  const list = cards;
  const from = list.indexOf(lastChoice);
  const target = list.indexOf(to);
  if (from === -1 || target === -1) return setSelection(to.paths, on);
  const range = list.slice(Math.min(from, target), Math.max(from, target) + 1);
  setSelection(range.flatMap((k) => k.paths), on);
}

function updateSelection() {
  const count = chosenPaths.size;
  selectionBar.hidden = count === 0;
  selectionCount.textContent = `${count} selected`;
  refreshExtract();
  if (detail.open) {
    const on = chosenPaths.has(activePath);
    detailSelect.textContent = on ? 'Remove from selection' : 'Add to selection';
    detailSelect.setAttribute('aria-pressed', String(on));
  }
}

copyPathsOnClick(selectionCopy, chosenPaths);

document.querySelector('#selectie-alles').addEventListener('click', () => {
  setSelection(cards.flatMap((k) => k.paths), true);
});

document.querySelector('#selectie-wis').addEventListener('click', () => {
  setSelection([...chosenPaths], false);
  lastChoice = null;
});

detailSelect.addEventListener('click', () => {
  setSelection(familyPerPath.get(activePath) ?? [activePath], !chosenPaths.has(activePath));
});

const reorder = () => layoutChips(chipButtons);

const syncSubtypes = (counts = null) => syncChipStates(chipButtons, {
  countOf: counts ? (chip) => counts.get(`${chip.field}|${chip.id}`) ?? 0 : null,
  skip: (chip) => chip.extra && !filtersOpen && chip.state.get(chip.id) === undefined,
});

const buildChipRow = (container, head, items, state, field, options) =>
  chipRow(chipButtons, container, head, items, state, field, (id) => {
    if (items.find((i) => i.id === id)?.parent || items.some((i) => i.parent === id)) { refresh(); return; }
    syncSubtypes();
    reorder();
    filter();
  }, options);

function buildTagBar(tags) {
  const container = document.querySelector('#tagbalk');

  const kinds = tags.filter((t) => t.type === 'kind');
  const shape = buildChipRow(
    container,
    'Kind',
    [
      ...kinds.map((t) => ({ id: t.id, name: chipName(t), full: t.name, hint: t.description, parent: kindParent(t.id), icon: kindParent(t.id) ? '' : kindIcon(t.id) })),
      { id: WITHOUT, name: 'No kind', hint: 'Models the migration could not resolve to a kind — tag them in the model panel' },
    ],
    kindState,
    'kinds',
  );
  buildChipRow(
    container,
    'Size',
    SIZE_CLASSES.map((k) => ({ id: k.id, name: k.sign, hint: k.hint })),
    sizeState,
    'sizes',
    { shareRow: shape, extra: true },
  );
  const lintRow = buildChipRow(
    container,
    'Lint',
    LINT_LEVELS.map((k) => ({ id: k.id, name: k.name, hint: k.hint, dot: true })),
    lintState,
    'lint',
    { extra: true },
  );
  buildChipRow(
    container,
    'Check',
    LINT_CHECKS.map((k) => ({ id: k.id, name: k.name, hint: k.hint, dot: true })),
    checkState,
    'checks',
    { shareRow: lintRow, extra: true },
  );

  for (const { type, head, extra = false } of TAG_TYPES) {
    const own = tags.filter((t) => (t.type ?? 'tag') === type);
    if (own.length === 0) continue;
    buildChipRow(
      container,
      head,
      own.map((t) => ({ id: t.id, name: chipName(t), full: t.name, hint: t.description, parent: t.parent ?? null })),
      tagState,
      'tags',
      { byCount: true, extra },
    );
  }
}

function refresh() {
  const counts = new Map();
  const bump = (key) => counts.set(key, (counts.get(key) ?? 0) + 1);
  for (const model of catalog.models) {
    bump(`sizes|${model.size}`);
    for (const id of (model.kind ? kindChain(model.kind) : [WITHOUT])) bump(`kinds|${id}`);
    for (const id of withParents(model.tags ?? [])) bump(`tags|${id}`);
    for (const id of lintLevels(model)) bump(`lint|${id}`);
    for (const id of lintChecks(model)) bump(`checks|${id}`);
  }
  syncSubtypes(counts);
  syncSubtypes();
  reorder();

  filter();
}

const recolourButton = document.querySelector('#recolours');
const flagButton = document.querySelector('#gevlagd');
const resetButton = document.querySelector('#alles-wis');

function showToggles() {
  recolourButton.setAttribute('aria-pressed', String(hideRecolours));
  flagButton.setAttribute('aria-pressed', String(flaggedOnly));
}

function showReset() {
  const special = kindState.get(HIDDEN_AT_START) === 'not';
  const active = colorState.size + tagState.size + sizeState.size + kindState.size - Number(special)
    + lintState.size + checkState.size + Number(flaggedOnly) + Number(hideRecolours);
  resetButton.hidden = active === 0 && special;
  resetButton.textContent = active ? `Reset ${active}` : 'Reset';
}

function onClear() {
  clearStates([colorState, tagState, sizeState, kindState, lintState, checkState], chipButtons);
  kindState.set(HIDDEN_AT_START, 'not');
  flaggedOnly = false;
  hideRecolours = false;
  showToggles();
  syncSubtypes();
  reorder();
  filter();
}

const tagGroup = (id) => {
  const type = register.tags.get(id)?.type ?? 'tag';
  return type === 'attribute' ? id.split('-')[0] : type;
};
const ANY_TAG_GROUPS = new Set(['artist', 'storeys', 'style', 'grid', 'scale']);

function activeRules() {
  const rule = (field, states, own, any, mine = () => true) => {
    const only = keysWith(states, 'only');
    const not = keysWith(states, 'not');
    return {
      field, own, any, mine,
      only: only.filter((id) => field !== 'kinds' || !only.some((other) => other !== id && other.startsWith(`${id}-`))),
      not,
    };
  };
  const groups = Map.groupBy([...tagState], ([id]) => tagGroup(id));
  return [
    rule('colors', colorState, (own) => own.colors, true),
    rule('kinds', kindState, (own) => own.kinds, true),
    rule('sizes', sizeState, (own) => own.sizes, true),
    rule('lint', lintState, (own) => own.lint, true),
    rule('checks', checkState, (own) => own.checks, true),
    ...[...groups].map(([group, states]) =>
      rule('tags', new Map(states), (own) => own.tags, ANY_TAG_GROUPS.has(group), (id) => tagGroup(id) === group)),
  ].filter((r) => r.only.length || r.not.length);
}

const ownFields = (model) => ({
  colors: model.colors ?? [],
  kinds: model.kind ? kindChain(model.kind) : [WITHOUT],
  sizes: [model.size],
  lint: lintLevels(model),
  checks: lintChecks(model),
  tags: withParents(model.tags ?? []),
});

let matched = new Set();
const modelFilter = (model) => matched.has(model);

function countLive() {
  const rules = activeRules();
  const live = new Map();
  const bump = (field, ids) => {
    for (const id of ids) live.set(`${field}|${id}`, (live.get(`${field}|${id}`) ?? 0) + 1);
  };
  const onlyHit = (rule, ids) => !rule.only.length
    || (rule.any ? rule.only.some((id) => ids.includes(id)) : rule.only.every((id) => ids.includes(id)));
  matched = new Set();
  for (const model of catalog.models) {
    if ((flaggedOnly && !isFlagged(model.id)) || (hideRecolours && model.recolourOf)) continue;
    const own = ownFields(model);
    const failing = rules.filter((r) => !onlyHit(r, r.own(own)) || r.not.some((id) => r.own(own).includes(id)));
    if (!failing.length) {
      matched.add(model);
      for (const [field, ids] of Object.entries(own)) bump(field, ids);
    } else if (failing.length === 1) {
      const [rule] = failing;
      if (rule.any || onlyHit(rule, rule.own(own))) bump(rule.field, rule.own(own).filter(rule.mine));
    }
  }
  for (const chip of chipButtons) {
    const count = live.get(`${chip.field}|${chip.id}`) ?? 0;
    chip.countEl.textContent = count;
    chip.element.classList.toggle('no-match', !count && !chip.state.has(chip.id));
  }
  for (const swatch of document.querySelectorAll('.staal')) {
    const hex = swatch.dataset.sleutel;
    const count = live.get(`colors|${hex}`) ?? 0;
    swatch.classList.toggle('no-match', !count && !colorState.has(hex));
    swatch.title = `${colorNames.get(hex)} ${hex} — ${number.format(count)} models`;
    swatch.setAttribute('aria-label', swatch.title);
  }
}

function filter() {
  showReset();
  countLive();
  buildPanel();

  const shown = cards.reduce((sum, card) => sum + card.family.length, 0);
  summary.textContent =
    `${number.format(shown)} / ${number.format(totals.models)} models · ${totals.kits} kits`;

  for (const section of sections) {
    section.element.hidden = section.cards.length === 0;
    section.countEl.textContent = number.format(section.cards.length);
  }
  layoutCards();

  emptyMessage.hidden = cards.length > 0;
}

async function loadThumbs() {
  try {
    const response = await fetch(stamped('catalog/build/thumbs.json'));
    if (!response.ok) return;
    const data = await response.json();
    for (const [kind, sheet] of Object.entries(data.sheets ?? {})) sheets.set(kind, sheet);
    for (const [id, own] of Object.entries(data.models ?? {})) if (sheets.has(own.kind)) thumbs.set(id, own);
  } catch {}
}

async function loadJson(path) {
  const response = await fetch(stamped(path));
  if (!response.ok) throw new Error(`${path} not found (${response.status})`);
  return response.json();
}

let factsReady = false;
let factsLoading = null;
function loadFacts() {
  factsLoading ??= loadJson('catalog/build/catalog-facts.json').then((facts) => {
    for (const [id, own] of Object.entries(facts)) Object.assign(register.models.get(id), own);
    factsReady = true;
  }).catch((error) => {
    factsLoading = null;
    throw error;
  });
  return factsLoading;
}

async function start() {
  const thumbsLoading = loadThumbs();
  const data = await loadJson('catalog/build/catalog-list.json');
  for (const model of data.models) hydrate(model, WORKFILES);

  const kits = new Map(data.kits.map((k) => [k.slug, k]));

  register.kits = kits;
  register.kinds = new Map((data.tags ?? []).filter((t) => t.type === 'kind').map((t) => [t.id, t]));
  setKindOrder([...register.kinds.keys()]);
  register.models = new Map(data.models.map((m) => [m.id, m]));
  register.variants = new Map((data.variants ?? []).map((v) => [v.id, v.members]));

  totals = { models: data.models.length, kits: data.kits.length };

  variantMain = new Map((data.variants ?? []).map((v) => [v.id, v.main]));
  catalog = data;

  register.tags = new Map((data.tags ?? []).map((t) => [t.id, t]));
  parentOf.clear();
  childrenOf.clear();
  for (const tag of data.tags ?? []) {
    if (!tag.parent) continue;
    parentOf.set(tag.id, tag.parent);
    childrenOf.set(tag.parent, [...(childrenOf.get(tag.parent) ?? []), tag.id]);
  }

  await thumbsLoading;

  const bands = data.bands ?? [];
  const colors = collectColors(data.models, new Map(bands.map((b) => [b.hex, b.name])));
  colorNames = new Map(colors.map((c) => [c.hex, c.name]));
  buildColorBar(colors, colorState, () => filter());
  setBands(bands);
  buildTagBar(data.tags ?? []);
  setPageParts();
  refreshExtract = mountExtractBar();

  resetButton.addEventListener('click', onClear);

  const selectButton = document.querySelector('#kiesmodus');
  selectButton.addEventListener('click', () => {
    selectMode = !selectMode;
    selectButton.setAttribute('aria-pressed', String(selectMode));
    document.body.classList.toggle('kiesmodus', selectMode);
  });

  recolourButton.addEventListener('click', () => {
    hideRecolours = !hideRecolours;
    showToggles();
    filter();
  });

  flagButton.addEventListener('click', () => {
    flaggedOnly = !flaggedOnly;
    showToggles();
    filter();
  });

  const filterButton = document.querySelector('#filterpaneel');
  filterButton.addEventListener('click', () => {
    filtersOpen = !filtersOpen;
    filterButton.setAttribute('aria-pressed', String(filtersOpen));
    filterButton.setAttribute('aria-expanded', String(filtersOpen));
    syncSubtypes();
    reorder();
    filter();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  const lightButton = document.querySelector('#licht');
  lightButton.addEventListener('click', () => {
    flatMode.on = !flatMode.on;
    lightButton.setAttribute('aria-pressed', String(flatMode.on));

    for (const box of madeBoxes()) {
      if (box.dataset.thumb) {
        const image = box.querySelector('img');
        if (image) image.src = thumbSrc(box);
        continue;
      }
      delete box.dataset.momentopname;
      const viewer = box.querySelector('model-viewer');
      if (viewer) setLighting(viewer, '0.6');
      else if (box.querySelector('img')) attachViewer(box);
    }
    const detailViewerEl = detailViewer.querySelector('model-viewer');
    if (detailViewerEl) setLighting(detailViewerEl, '0.7');
  });

  const wireButton = document.querySelector('#wire');
  wireButton.addEventListener('click', () => {
    wireMode.on = !wireMode.on;
    wireButton.setAttribute('aria-pressed', String(wireMode.on));
    if (wireMode.on) loadViewer();

    for (const box of madeBoxes()) {
      delete box.dataset.momentopname;
      if (box.dataset.thumb) {
        if (wireMode.on) observer.observe(box);
        else {
          observer.unobserve(box);
          showThumb(box, Number(box.dataset.at));
        }
        continue;
      }
      const viewer = box.querySelector('model-viewer');
      if (viewer) setWire(viewer);
      else if (box.querySelector('img')) box.replaceChildren();
    }
    const detailViewerEl = detailViewer.querySelector('model-viewer');
    if (detailViewerEl) setWire(detailViewerEl);
  });

  const groupingChoice = document.querySelector('#groepering');
  const levelBox = document.querySelector('#kind-level');
  const [levelLess, levelMore] = levelBox.querySelectorAll('button');
  maxDepth = Math.max(1, ...data.models.map((m) => (m.kind ? kindChain(m.kind).length : 0)));
  kindDepth = maxDepth;
  groupingChoice.value = grouping;
  const showLevel = () => {
    levelBox.hidden = grouping !== 'kind';
    levelBox.querySelector('output').textContent = kindDepth || 'auto';
    levelLess.disabled = kindDepth === 0;
    levelMore.disabled = kindDepth === maxDepth;
  };
  const setLevel = (by) => {
    kindDepth = Math.min(maxDepth, Math.max(0, kindDepth + by));
    showLevel();
    filter();
  };
  levelLess.addEventListener('click', () => setLevel(-1));
  levelMore.addEventListener('click', () => setLevel(1));
  showLevel();
  groupingChoice.addEventListener('change', () => {
    grouping = groupingChoice.value;
    showLevel();
    filter();
  });

  const sortingChoice = document.querySelector('#sortering');
  const directionButton = document.querySelector('#sort-direction');
  sortingChoice.value = sorting;
  const showDirection = () => {
    const words = SORTS[sorting][direction] ?? (direction === 'asc' ? 'fewest first' : 'most first');
    directionButton.textContent = direction === 'asc' ? '↑' : '↓';
    directionButton.title = `${words} — tap to flip`;
    directionButton.setAttribute('aria-label', directionButton.title);
  };
  showDirection();
  directionButton.addEventListener('click', () => {
    direction = direction === 'asc' ? 'desc' : 'asc';
    showDirection();
    filter();
  });
  sortingChoice.addEventListener('change', async () => {
    const wanted = sortingChoice.value;
    if (wanted !== 'name' && !factsReady) {
      summary.textContent = 'Loading measurements…';
      try {
        await loadFacts();
      } catch (error) {
        sortingChoice.value = sorting;
        filter();
        summary.textContent = `Could not load the measurements: ${error.message}`;
        return;
      }
      if (sortingChoice.value !== wanted) return;
    }
    sorting = wanted;
    direction = SORTS[sorting].first ?? 'desc';
    showDirection();
    filter();
  });

  const perRowChoice = document.querySelector('#per-rij');
  const setPerRow = (n) => {
    perRowChoice.value = n;
    if (n) document.body.style.setProperty('--per-rij', n);
    else document.body.style.removeProperty('--per-rij');
    document.body.toggleAttribute('data-per-rij', Boolean(n));
    layoutCards();
  };
  setPerRow(readStore('catalogus-per-rij').n ?? '');
  perRowChoice.addEventListener('change', () => {
    setPerRow(perRowChoice.value);
    writeStore('catalogus-per-rij', { n: perRowChoice.value });
  });

  const raw = location.hash.slice(1);
  const anchor = raw;
  refresh();
  onTagEdit(() => {
    for (const model of register.models.values()) {
      model.kind = effectiveKind(model, register.tags);
    }
    if (!detail.open) refresh();
  });
  document.getElementById(anchor)?.scrollIntoView();
}

start().catch((error) => {
  summary.textContent = `Could not load the catalog: ${error.message}`;
  console.error(error);
});
