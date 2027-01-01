import { stamped } from './stamps.js?v=04e3ee3113';
import { loadWords, makeSearch } from './search.js?v=6c097d2534';
import {
  number, dimensions, readableBytes, longest, modelUrl, foldVariants, span, glyph,
  flatMode, setLighting, wireMode, setWire, watchViewers, makeSelection, choiceChip,
  copyPathsOnClick, copyWithFeedback, fillFacts,
} from './shared.js?v=8703770226';
import { buildChipRow, clearStates, keysWithState, layoutChips, syncSubtypes } from './chiprij.js?v=681fe8a76c';
import { FAMILY_HUES, makeGrid, mountPerRow } from './grid.js?v=bb393f0ed4';
import { isFlagged, setFlag, onChange as onFlag } from './flags.js?v=06b528cce2';
import { startSync } from './sync.js?v=3c5222cf3d';
import './bouwstempel.js?v=802fd9d5e1';

const el = (sel) => document.querySelector(sel);

const SOURCE = document.body.dataset.source;
const LIST = `../build/${SOURCE}.json`;

const REASONS = {
  style: { name: 'Style', long: 'its style does not fit the island' },
  dedupe: { name: 'Duplicate', long: 'the catalog already has this shape' },
  size: { name: 'Size', long: 'it is too small for the island' },
};

const STATUSES = [
  { id: 'out', name: 'Taken out', hint: 'From an imported pack, but not in the catalog' },
  { id: 'never', name: 'Never imported', hint: 'From a pack that was never imported' },
];

const SORTS = {
  name: { first: 'asc', asc: 'A to Z', desc: 'Z to A' },
  pack: { first: 'asc', asc: 'A to Z', desc: 'Z to A' },
  match: { of: (m) => hits.scores.get(m.id), asc: 'worst match first', desc: 'best match first' },
  size: { of: longest, asc: 'smallest first', desc: 'largest first' },
  tris: { of: (m) => m.tris },
  tpu: { of: (m) => m.tpu },
  bytes: { of: (m) => m.bytes, asc: 'smallest first', desc: 'largest first' },
};

const register = { models: [], packs: new Map(), variants: new Map(), byId: new Map() };
const variantMain = new Map();
const cards = [];
const sections = [];

const states = { section: new Map(), reason: new Map(), status: new Map(), pack: new Map() };
const chipButtons = [];
const view = { grouping: 'pack', sorting: 'name', direction: 'asc' };
let beforeSearch = null;
let flaggedOnly = false;
let flagsStale = false;
let searchModels = null;
let hits = null;

const panel = el('#paneel');
const selection = makeSelection(() => updateSelection());
const { chosen: chosenPaths, cardsPerPath, set: setSelection } = selection;
const { addSection, layoutCards, keepPlace } = makeGrid({ panel, sections, selection, makeCard });
let lastChoice = null;
let selectMode = false;
let swipe = null;

const observer = watchViewers();

const packOf = (model) => register.packs.get(model.kit);

const FIELDS = {
  section: (model) => model.section,
  reason: (model) => model.reason,
  status: (model) => (packOf(model).kit ? 'out' : 'never'),
  pack: (model) => model.kit,
};

const dialog = el('#detail');
const detailSelect = el('#detail-selecteer');
const detailFlag = el('#detail-vlag');
let active = null;

function whyNot(model) {
  const pack = packOf(model);
  if (SOURCE === 'reject') return `Turned down: ${REASONS[model.reason]?.long ?? 'no reason noted'}`;
  return pack.kit ? `Pack imported as ${pack.kit}, this model is not in the catalog` : 'Pack never imported';
}

function showFlag() {
  const on = isFlagged(active.id);
  detailFlag.textContent = on ? 'Unflag' : 'Flag';
  detailFlag.setAttribute('aria-pressed', String(on));
}

function showDetail(model) {
  active = model;
  showFlag();
  el('#detail-naam').textContent = model.name;
  el('#detail-herkomst').textContent = [packOf(model).name, model.section].filter(Boolean).join(' › ');

  const viewer = document.createElement('model-viewer');
  viewer.src = modelUrl(model);
  viewer.alt = `3D model ${model.name}`;
  viewer.setAttribute('camera-controls', '');
  viewer.setAttribute('camera-orbit', '35deg 68deg auto');
  viewer.setAttribute('shadow-softness', '0.9');
  viewer.setAttribute('auto-rotate', '');
  viewer.setAttribute('rotation-per-second', '18deg');
  setLighting(viewer, '0.7');
  setWire(viewer);
  el('#detail-viewer').replaceChildren(viewer);

  fillFacts(el('#detail-gegevens'), [
    [{ kop: 'Why', vol: 'Why it is not in the catalog', waarde: whyNot(model) }],
    [
      { kop: 'Size', vol: 'Size (w × d × h)', waarde: dimensions(model.wdh) },
      ...(model.scaled ? [] : [{ kop: 'Scale', waarde: 'as in the source' }]),
    ],
    [
      { kop: 'Tris', vol: 'Triangles', waarde: number.format(model.tris) },
      { kop: '/ unit', vol: 'Triangles per unit', waarde: Number.isFinite(model.tpu) ? number.format(model.tpu) : '—' },
      { kop: 'Mats', vol: 'Materials', waarde: number.format(model.mat) },
      { kop: 'File', vol: 'File size', waarde: readableBytes(model.bytes) },
    ],
    [{ kop: 'Path', waarde: model.path }],
    [{ kop: 'Source', vol: 'Source file', waarde: model.file }],
  ]);

  const members = (register.variants.get(model.variant) ?? [])
    .map((id) => register.byId.get(id))
    .filter(Boolean);
  el('#detail-variant').hidden = members.length < 2;
  el('#detail-variant-keuze').replaceChildren(
    ...members.map((v) =>
      choiceChip(v.name, v.id === model.id, () => showDetail(v), el('#detail-variant-keuze'), v.path, selection),
    ),
  );

  el('#detail-download').href = modelUrl(model);
  el('#detail-download').setAttribute('download', `${model.name}.glb`);

  if (!dialog.open) dialog.showModal();
  updateSelection();
}

dialog.addEventListener('close', () => {
  el('#detail-viewer').replaceChildren();
  if (!flagsStale) return;
  flagsStale = false;
  keepPlace(draw, active.path);
});
dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
el('#detail-sluit').addEventListener('click', () => dialog.close());
el('#detail-kopieer').addEventListener('click', (e) => copyWithFeedback(active.path, e.currentTarget));
detailFlag.addEventListener('click', () => setFlag(active.id, !isFlagged(active.id)));

onFlag(() => {
  if (!dialog.open) {
    keepPlace(draw);
    return;
  }
  showFlag();
  flagsStale = true;
});

detailSelect.addEventListener('click', () => {
  setSelection([active.path], !chosenPaths.has(active.path));
});

const selectionBar = el('#selectiebalk');
const selectionCount = el('#selectiebalk-telling');
const selectionCopy = el('#selectie-kopieer');

function pickRange(to, on) {
  const from = cards.indexOf(lastChoice);
  const target = cards.indexOf(to);
  if (from === -1 || target === -1) return setSelection(to.paths, on);
  const range = cards.slice(Math.min(from, target), Math.max(from, target) + 1);
  setSelection(range.flatMap((k) => k.paths), on);
}

function updateSelection() {
  const count = chosenPaths.size;
  selectionBar.hidden = count === 0;
  selectionCount.textContent = `${count} selected`;
  if (dialog.open) {
    const on = chosenPaths.has(active.path);
    detailSelect.textContent = on ? 'Remove from selection' : 'Add to selection';
    detailSelect.setAttribute('aria-pressed', String(on));
  }
}

copyPathsOnClick(selectionCopy, chosenPaths);

el('#selectie-alles').addEventListener('click', () => {
  setSelection(cards.flatMap((k) => k.paths), true);
});

el('#selectie-wis').addEventListener('click', () => {
  setSelection([...chosenPaths], false);
  lastChoice = null;
});

function makeItem({ model, variants }) {
  const family = [model, ...variants];
  const item = { model, family, path: model.path, paths: family.map((m) => m.path) };
  cards.push(item);
  for (const path of item.paths) {
    if (cardsPerPath.has(path)) cardsPerPath.get(path).push(item);
    else cardsPerPath.set(path, [item]);
  }
  return item;
}

function makeCard(item) {
  const { model, family, paths } = item;

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'kaart';
  card.title = model.name;

  const box = document.createElement('div');
  box.className = 'kaart-viewer';
  box.dataset.src = modelUrl(model);
  box.dataset.alt = `3D model ${model.name} from ${packOf(model).name}`;

  const glyphs = span('kaart-glyfen');
  if (isFlagged(model.id)) glyphs.append(glyph('vlag', '⚑', 'Flagged — unflag it in the model panel'));
  if (family.length > 1) {
    glyphs.append(glyph('variant', `◑${family.length - 1}`,
      `${family.length} colours of the same shape — viewable in the model panel`));
  }
  card.append(box, glyphs);

  card.addEventListener('click', () => {
    if (selectMode) setSelection(paths, !chosenPaths.has(model.path));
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
  holder.dataset.pad = model.path;
  holder.append(card, pick);

  Object.assign(item, { element: holder, checkbox, box });
  observer.observe(box);

  checkbox.addEventListener('click', (e) => {
    if (e.shiftKey && lastChoice && lastChoice !== item) pickRange(item, checkbox.checked);
    else setSelection(paths, checkbox.checked);
    lastChoice = item;
  });
}

function sortOrder() {
  const sign = view.direction === 'desc' ? -1 : 1;
  const byName = (a, b) => a.name.localeCompare(b.name, 'en') || a.kit.localeCompare(b.kit);
  if (view.sorting === 'name') return (a, b) => sign * byName(a, b);
  if (view.sorting === 'pack') return (a, b) => sign * packOf(a).name.localeCompare(packOf(b).name) || byName(a, b);
  const { of } = SORTS[view.sorting];
  return (a, b) => {
    const x = of(a);
    const y = of(b);
    const noX = !Number.isFinite(x);
    const noY = !Number.isFinite(y);
    if (noX || noY) return noX - noY || byName(a, b);
    return sign * (x - y) || byName(a, b);
  };
}

function matching() {
  const rules = Object.entries(states)
    .map(([field, state]) => ({ field, only: keysWithState(state, 'only'), not: keysWithState(state, 'not') }))
    .filter((rule) => rule.only.length || rule.not.length);
  const live = new Map();
  const bump = (field, model) => {
    const key = `${field}|${FIELDS[field](model)}`;
    live.set(key, (live.get(key) ?? 0) + 1);
  };
  const found = [];
  for (const model of register.models) {
    if (hits && !hits.scores.has(model.id)) continue;
    if (flaggedOnly && !isFlagged(model.id)) continue;
    const failing = rules.filter(({ field, only, not }) => {
      const own = FIELDS[field](model);
      return (only.length && !only.includes(own)) || not.includes(own);
    });
    if (!failing.length) {
      found.push(model);
      for (const field of Object.keys(FIELDS)) bump(field, model);
    } else if (failing.length === 1) bump(failing[0].field, model);
  }
  for (const chip of chipButtons) {
    const count = live.get(`${chip.field}|${chip.id}`) ?? 0;
    chip.countEl.textContent = count;
    chip.element.classList.toggle('no-match', !count && !chip.state.has(chip.id));
  }
  return found;
}

function buildPanel(models) {
  observer.disconnect();
  cards.length = 0;
  sections.length = 0;
  cardsPerPath.clear();
  lastChoice = null;
  panel.replaceChildren();

  const byPack = view.grouping === 'pack';
  const blocks = byPack
    ? [...Map.groupBy(models, (m) => m.kit)]
      .map(([slug, own]) => ({ title: register.packs.get(slug).name, models: own }))
      .sort((a, b) => a.models.length - b.models.length || a.title.localeCompare(b.title))
    : models.length ? [{ title: hits ? 'Found' : 'All models', models }] : [];

  blocks.forEach((block, at) => {
    const own = [];
    const parts = byPack ? [...Map.groupBy(block.models, (m) => m.section ?? '')].sort(([a], [b]) => a.localeCompare(b)) : [['', block.models]];
    parts.forEach(([name, part], i) => {
      const items = foldVariants(part, variantMain).map(makeItem);
      if (byPack) for (const item of items) Object.assign(item, { hue: (name ? i : at) % FAMILY_HUES, shade: '20%' });
      if (name) items[0].label = { name, short: name, cards: items };
      own.push(...items);
    });
    const { section, grid } = addSection({ title: block.title, count: own.length });
    section.classList.toggle('paneel', byPack);
    grid.classList.toggle('soorten', byPack);
    panel.append(section);
    sections.push({ element: section, grid, byKind: byPack, cards: own });
  });
}

function draw() {
  const models = matching().sort(sortOrder());
  buildPanel(models);
  layoutCards();

  el('#leeg').hidden = models.length > 0;
  el('#samenvatting').textContent =
    `${number.format(models.length)} / ${number.format(register.models.length)} models · ${hits?.note || `${register.packs.size} packs`}`;

  const picked = Object.values(states).reduce((sum, state) => sum + state.size, 0) + Number(Boolean(hits)) + Number(flaggedOnly);
  el('#alles-wis').hidden = !picked;
  el('#alles-wis').textContent = `Reset ${picked}`;

  const packs = keysWithState(states.pack, 'only');
  el('#judge').href = `judge.html?source=${SOURCE}${packs.length === 1 ? `&kit=${encodeURIComponent(packs[0])}` : ''}`;
}

function showView() {
  el('#groepering').value = view.grouping;
  el('#sortering [value="match"]').hidden = !hits;
  el('#sortering').value = view.sorting;
  const words = SORTS[view.sorting][view.direction] ?? (view.direction === 'asc' ? 'fewest first' : 'most first');
  const button = el('#sort-direction');
  button.textContent = view.direction === 'asc' ? '↑' : '↓';
  button.title = `${words} — tap to flip`;
  button.setAttribute('aria-label', button.title);
}

function search(text) {
  hits = searchModels(text);
  if (hits && !beforeSearch) {
    beforeSearch = { ...view };
    Object.assign(view, { grouping: 'geen', sorting: 'match', direction: 'desc' });
  } else if (!hits && beforeSearch) {
    Object.assign(view, beforeSearch);
    beforeSearch = null;
  }
  showView();
  draw();
  scrollTo({ top: hits ? el('.sort-bar').offsetTop - el('.kop').offsetHeight : 0 });
}

function buildChips() {
  const container = el('#tagbalk');
  const counts = new Map();
  for (const model of register.models) {
    for (const [field, of] of Object.entries(FIELDS)) {
      const key = `${field}|${of(model)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const row = (head, field, items, options) => {
    const used = items.filter(({ id }) => counts.has(`${field}|${id}`));
    if (used.length < 2) return;
    buildChipRow(chipButtons, container, head, used, states[field], field, () => {
      layoutChips(chipButtons);
      draw();
    }, options);
  };
  const names = [...new Set(register.models.map((m) => m.section).filter(Boolean))].sort();
  row('Status', 'status', STATUSES, { shareRow: el('#list-row') });
  row('Reason', 'reason', Object.entries(REASONS).map(([id, { name, long }]) => ({ id, name, hint: long })));
  row('Section', 'section', names.map((name) => ({ id: name, name })));
  row('Pack', 'pack', [...register.packs.values()].map(({ slug, short, name }) => ({ id: slug, name: short, full: name })), { byCount: true });
  syncSubtypes(chipButtons, { countOf: (chip) => counts.get(`${chip.field}|${chip.id}`) ?? 0 });
  layoutChips(chipButtons);
}

const toggle = (button, on) => button.setAttribute('aria-pressed', String(on));

function redrawBoxes(apply) {
  for (const { box } of cards) {
    if (!box) continue;
    delete box.dataset.momentopname;
    const viewer = box.querySelector('model-viewer');
    if (viewer) apply(viewer);
    else box.replaceChildren();
  }
}

async function start() {
  const [response] = await Promise.all([fetch(stamped(LIST)), loadWords()]);
  if (!response.ok) throw new Error(`${LIST} not found (${response.status}) — run node catalog/tools/build-lists.mjs`);
  const data = await response.json();

  for (const model of data.models) {
    model.id = `${model.kit}/${model.name}`;
    model.path = `${data.modelPath}/${model.kit}/${model.name}.glb`;
    register.byId.set(model.id, model);
  }
  for (const group of data.variants ?? []) {
    register.variants.set(group.id, group.members);
    variantMain.set(group.id, group.main);
  }
  register.models = data.models;
  register.packs = new Map(
    data.sources.map((s) => [s.slug, { ...s, short: s.name.replace(/\s+(Kit|Pack)$/, '') }]),
  );
  searchModels = makeSearch(register.models, { kits: register.packs });
  buildChips();

  const searchBox = el('#search');
  let typing = 0;
  searchBox.addEventListener('input', () => {
    clearTimeout(typing);
    typing = setTimeout(() => search(searchBox.value), 150);
  });

  el('#groepering').addEventListener('change', (e) => { view.grouping = e.target.value; draw(); });
  el('#sortering').addEventListener('change', (e) => {
    view.sorting = e.target.value;
    view.direction = SORTS[view.sorting].first ?? 'desc';
    showView();
    draw();
  });
  el('#sort-direction').addEventListener('click', () => {
    view.direction = view.direction === 'asc' ? 'desc' : 'asc';
    showView();
    draw();
  });

  const flagButton = el('#gevlagd');
  flagButton.addEventListener('click', () => {
    flaggedOnly = !flaggedOnly;
    toggle(flagButton, flaggedOnly);
    draw();
  });

  el('#alles-wis').addEventListener('click', () => {
    clearStates(Object.values(states), chipButtons);
    flaggedOnly = false;
    toggle(flagButton, false);
    layoutChips(chipButtons);
    searchBox.value = '';
    if (hits) search('');
    else draw();
  });

  const selectButton = el('#kiesmodus');
  selectButton.addEventListener('click', () => {
    selectMode = !selectMode;
    toggle(selectButton, selectMode);
    document.body.classList.toggle('kiesmodus', selectMode);
  });

  const cardUnder = (x, y) => document.elementFromPoint(x, y)?.closest('.kaart-houder[data-pad]');

  panel.addEventListener('pointerdown', (e) => {
    if (!selectMode || e.button !== 0) return;
    if (e.target.closest('.kaart-kies, .soort-label')) return;
    const holder = e.target.closest('.kaart-houder[data-pad]');
    if (!holder) return;
    const path = holder.dataset.pad;
    swipe = { on: !chosenPaths.has(path), done: new Set([path]) };
    setSelection(cardsPerPath.get(path)[0].paths, swipe.on);
    lastChoice = cardsPerPath.get(path)[0];
    panel.setPointerCapture(e.pointerId);
  });

  panel.addEventListener('pointermove', (e) => {
    if (!swipe) return;
    const holder = cardUnder(e.clientX, e.clientY);
    if (!holder || swipe.done.has(holder.dataset.pad)) return;
    swipe.done.add(holder.dataset.pad);
    setSelection(cardsPerPath.get(holder.dataset.pad)[0].paths, swipe.on);
  });

  for (const name of ['pointerup', 'pointercancel']) {
    panel.addEventListener(name, () => { swipe = null; });
  }

  const lightButton = el('#licht');
  lightButton.addEventListener('click', () => {
    flatMode.on = !flatMode.on;
    lightButton.setAttribute('aria-pressed', String(flatMode.on));
    redrawBoxes((viewer) => setLighting(viewer, '0.6'));
    for (const viewer of document.querySelectorAll('.detail-viewer model-viewer')) setLighting(viewer, '0.7');
  });

  el('#wire').addEventListener('click', (e) => {
    wireMode.on = !wireMode.on;
    e.currentTarget.setAttribute('aria-pressed', String(wireMode.on));
    redrawBoxes(setWire);
    for (const viewer of document.querySelectorAll('.detail-viewer model-viewer')) setWire(viewer);
  });

  mountPerRow(el('#per-rij'), layoutCards);
  showView();
  if (searchBox.value) search(searchBox.value);
  else draw();
  startSync();
}

start().catch((error) => {
  el('#samenvatting').textContent = `Could not load the list: ${error.message}`;
  console.error(error);
});
