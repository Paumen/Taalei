import { stamped } from './stamps.js?v=04e3ee3113';
import { loadWords, makeSearch } from './search.js?v=6b423de5f6';
import {
  number, unit, readableBytes, longest, kindChain, rootRank, setKindOrder, modelUrl, foldVariants,
  span, glyph, flatMode, setLighting, wireMode, setWire, watchViewers,
  makeSelection, choiceChip, copyPathsOnClick, copyWithFeedback,
} from './shared.js?v=a670aa0d82';
import './bouwstempel.js?v=44af05e814';

const el = (sel) => document.querySelector(sel);

const PAGE = {
  list: document.body.dataset.list ?? '../build/tbd.json',
  judge: document.body.dataset.judge ?? 'tbd',
  reject: 'reject' in document.body.dataset,
  npc: 'npc' in document.body.dataset,
};

const register = { models: [], packs: new Map(), kinds: new Map(), variants: new Map(), byId: new Map() };
const variantMain = new Map();

const kindLabel = (id) => (id ? kindChain(id).map((k) => register.kinds.get(k)?.name ?? k).join(' › ') : 'No kind');
const cards = [];
let sections = [];

const state = { search: '', pack: '', state: '', reason: '', grouping: 'bron', sorting: 'naam' };

const REASONS = {
  style: { label: 'style', tally: () => 'for style', long: 'its style does not fit the island' },
  dedupe: {
    label: 'duplicate',
    tally: (count) => (count === 1 ? 'as a duplicate' : 'as duplicates'),
    long: 'the catalog already has this shape',
  },
  size: { label: 'size', tally: () => 'for size', long: 'it is too small for the island' },
};

const reasonOf = (model) => REASONS[model.reason] ?? null;

const selection = makeSelection(() => updateSelection());
const { chosen: chosenPaths, cardsPerPath, set: setSelection } = selection;
let lastChoice = null;
let selectMode = false;
let swipe = null;

let searchModels = null;
let hits = null;

const nooitIngevoerd = (model) => !register.packs.get(model.kit)?.kit;

function matches(model) {
  if (state.pack && model.kit !== state.pack) return false;
  if (state.state === 'nooit' && !nooitIngevoerd(model)) return false;
  if (state.state === 'uit' && nooitIngevoerd(model)) return false;
  if (state.reason && model.reason !== state.reason) return false;
  if (hits && !hits.scores.has(model.id)) return false;
  return true;
}

const SORTINGS = {
  naam: (a, b) => a.name.localeCompare(b.name, 'en') || a.kit.localeCompare(b.kit),
  groot: (a, b) => longest(b) - longest(a),
  klein: (a, b) => longest(a) - longest(b),
  zwaar: (a, b) => b.tris - a.tris,
  licht: (a, b) => a.tris - b.tris,
};

const observer = watchViewers();

const dialog = el('#detail');
const detailSelect = el('#detail-selecteer');
let activePath = null;

function fact(list, name, value, wide) {
  if (value === undefined || value === null) return;
  const dt = document.createElement('dt');
  dt.textContent = name;
  const dd = document.createElement('dd');
  dd.textContent = value;
  if (wide) dt.className = dd.className = 'breed';
  list.append(dt, dd);
}

function showDetail(model) {
  const pack = register.packs.get(model.kit);
  activePath = model.path;
  el('#detail-naam').textContent = model.name;
  el('#detail-herkomst').textContent = PAGE.reject
    ? `${pack?.name ?? model.kit} — turned down because ${reasonOf(model)?.long ?? 'it does not fit the catalog'}`
    : nooitIngevoerd(model)
      ? `${pack?.name ?? model.kit} — this pack was never imported`
      : `${pack?.name ?? model.kit} — imported as “${pack?.kit}”, but this model is not in the catalog`;

  const viewer = document.createElement('model-viewer');
  viewer.src = modelUrl(model);
  viewer.alt = `3D model ${model.name} from ${pack?.name ?? model.kit}`;
  viewer.setAttribute('camera-orbit', '35deg 68deg auto');
  viewer.setAttribute('camera-controls', '');
  viewer.setAttribute('shadow-softness', '0.9');
  setLighting(viewer, '0.7');
  setWire(viewer);
  el('#detail-viewer').replaceChildren(viewer);

  const list = el('#detail-gegevens');
  list.replaceChildren();
  fact(list, 'Kind', `${kindLabel(model.kind)} (guessed from the name)`, true);
  fact(
    list,
    'Size',
    `${model.wdh.map((v) => unit.format(v)).join(' × ')} ${model.scaled ? 'units' : 'source units'}`,
    true,
  );
  if (PAGE.reject) fact(list, 'Turned down for', reasonOf(model)?.label ?? model.reason ?? 'unknown', true);
  fact(list, 'Triangles', number.format(model.tris));
  fact(list, 'Meshes', number.format(model.mat));
  fact(list, 'Preview', readableBytes(model.bytes));
  fact(list, 'Source file', model.file, true);
  fact(list, 'Path', model.path, true);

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
  el('#detail-kopieer').onclick = (e) => copyWithFeedback(model.path, e.currentTarget);

  updateSelection();
  dialog.showModal();
}

dialog.addEventListener('close', () => {
  el('#detail-viewer').replaceChildren();
  activePath = null;
});
el('#detail-sluit').addEventListener('click', () => dialog.close());

detailSelect.addEventListener('click', () => {
  if (activePath) setSelection([activePath], !chosenPaths.has(activePath));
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
    const on = chosenPaths.has(activePath);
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

function makeCard(model, variants = []) {
  const pack = register.packs.get(model.kit);

  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'kaart';
  card.title = model.name;

  const box = document.createElement('div');
  box.className = 'kaart-viewer';
  box.dataset.src = modelUrl(model);
  box.dataset.alt = `3D model ${model.name} from ${pack?.name ?? model.kit}`;

  const family = [model, ...variants];
  const familyPaths = family.map((m) => m.path);

  card.append(box);
  if (variants.length) {
    const glyphs = span('kaart-glyfen');
    glyphs.append(glyph('variant', String(family.length),
      `${family.length} colours of the same shape — the others are in the model panel`));
    card.append(glyphs);
  }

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
  holder.dataset.pad = model.path;
  holder.append(card, pick);

  observer.observe(box);
  const item = { element: holder, checkbox, path: model.path, paths: familyPaths, model, box };
  cards.push(item);

  for (const path of familyPaths) {
    const siblings = cardsPerPath.get(path);
    if (siblings) siblings.push(item);
    else cardsPerPath.set(path, [item]);
  }

  checkbox.addEventListener('click', (e) => {
    if (e.shiftKey && lastChoice && lastChoice !== item) pickRange(item, checkbox.checked);
    else setSelection(familyPaths, checkbox.checked);
    lastChoice = item;
  });

  return item;
}

function makeSection({ title, hint, count }) {
  const section = document.createElement('section');
  section.className = 'sectie';

  const head = document.createElement('div');
  head.className = 'sectie-kop';
  const titleEl = document.createElement('h2');
  titleEl.textContent = title;
  const countEl = span('aantal', number.format(count));
  head.append(titleEl, countEl);

  if (hint) {
    const p = document.createElement('p');
    p.className = 'uitleg';
    p.textContent = hint;
    head.append(p);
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
  grid.className = 'rooster';
  section.append(head, grid);
  return { section, grid, countEl };
}

function groupsFor(models) {
  if (state.grouping === 'geen') return [{ key: '', title: 'All models', models }];

  if (state.grouping === 'kind') {
    const per = new Map();
    for (const model of models) {
      const chain = model.kind ? kindChain(model.kind) : [];
      const key = chain[Math.min(2, chain.length) - 1] ?? '';
      if (!per.has(key)) per.set(key, []);
      per.get(key).push(model);
    }
    const rank = (id) => (id ? rootRank(id) : 99);
    return [...per]
      .map(([id, own]) => ({ key: id, title: id ? kindLabel(id) : 'No kind', models: own }))
      .sort((a, b) => rank(a.key) - rank(b.key) || a.models.length - b.models.length || a.title.localeCompare(b.title));
  }

  const per = new Map();
  for (const model of models) {
    const key = model.section ? `${model.kit}/${model.section}` : model.kit;
    if (!per.has(key)) per.set(key, []);
    per.get(key).push(model);
  }
  return [...per].map(([key, own]) => {
    const { kit: slug, section } = own[0];
    const pack = register.packs.get(slug);
    const listed = pack?.listed ?? own.length;
    return {
      key,
      title: section ? `${pack?.name ?? slug}: ${section}` : pack?.name ?? slug,
      hint: section
        ? `${own.length} models split off from the rest of this pack.`
        : PAGE.reject
        ? `${listed} of the ${pack?.inSource ?? own.length} models in this pack ${listed === 1 ? 'was' : 'were'} turned down: ${reasonBreakdown(own)}.`
        : pack?.kit
          ? `${listed} of ${pack.inSource} models in this pack are not in the catalog — the other ${pack.inCatalog} were imported as “${pack.kit}”.`
          : `This pack was never imported: none of its ${pack?.inSource ?? own.length} models are in the catalog.`,
      models: own,
    };
  }).sort((a, b) => a.models.length - b.models.length || a.title.localeCompare(b.title));
}

function reasonBreakdown(models) {
  const counts = new Map();
  for (const model of models) {
    const key = model.reason ?? '';
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => {
      const tally = REASONS[key]?.tally(count) ?? 'for an unnamed reason';
      return `${number.format(count)} ${tally}`;
    })
    .join(', ');
}

function draw() {
  const panel = el('#paneel');
  observer.disconnect();
  cards.length = 0;
  sections = [];
  cardsPerPath.clear();
  lastChoice = null;

  hits = searchModels(state.search);
  const gekozen = register.models.filter(matches).sort(SORTINGS[state.sorting]);
  panel.replaceChildren();

  for (const group of groupsFor(gekozen)) {
    if (group.models.length === 0) continue;
    const { section, grid } = makeSection({ title: group.title, hint: group.hint, count: group.models.length });
    const own = [];
    for (const { model, variants } of foldVariants(group.models, variantMain)) {
      const item = makeCard(model, variants);
      grid.append(item.element);
      own.push(item);
    }
    panel.append(section);
    sections.push({ element: section, cards: own });
  }

  el('#leeg').hidden = gekozen.length > 0;
  const total = register.models.length;
  el('#samenvatting').textContent =
    gekozen.length !== total
      ? `${number.format(gekozen.length)} of ${number.format(total)} models shown${hits?.note ? ` · ${hits.note}` : ''}`
      : PAGE.reject
        ? `${number.format(total)} models turned down, from ${register.packs.size} packs — ${reasonBreakdown(register.models)}`
        : PAGE.npc
          ? `${number.format(total)} NPC models in a source pack but not in the catalog, from ${register.packs.size} packs`
          : `${number.format(total)} models in a source pack but not in the catalog, from ${register.packs.size} packs`;

  const filtered = Boolean(state.search || state.pack || state.state || state.reason);
  el('#alles-wis').hidden = !filtered;

  const packButton = el('#judge-pack');
  const pack = state.pack ? register.packs.get(state.pack) : null;
  packButton.hidden = !pack;
  if (pack) {
    packButton.href = `judge.html?source=${PAGE.judge}&kit=${encodeURIComponent(pack.slug)}`;
    packButton.textContent = `Judge ${pack.short}`;
  }
}

async function start() {
  const [response] = await Promise.all([fetch(stamped(PAGE.list)), loadWords()]);
  if (!response.ok) throw new Error(`${PAGE.list} not found (${response.status}) — run node catalog/tools/build-lists.mjs`);
  const data = await response.json();

  const modelPath = data.modelPath ?? 'kits/tbd';
  for (const model of data.models) {
    model.id = `${model.kit}/${model.name}`;
    model.path = `${modelPath}/${model.kit}/${model.name}.glb`;
    register.byId.set(model.id, model);
  }

  for (const group of data.variants ?? []) {
    register.variants.set(group.id, group.members);
    variantMain.set(group.id, group.main);
  }

  register.models = data.models;
  register.kinds = new Map((data.kinds ?? []).map((k) => [k.id, k]));
  setKindOrder([...register.kinds.keys()]);
  register.packs = new Map(
    data.sources.map((s) => [s.slug, { ...s, short: s.name.replace(/\s+(Kit|Pack)$/, '') }]),
  );

  searchModels = makeSearch(register.models, { tags: register.kinds, kits: register.packs });

  const packChoice = el('#filter-bron');
  for (const pack of [...register.packs.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const option = document.createElement('option');
    option.value = pack.slug;
    option.textContent = `${pack.name} (${pack.listed})`;
    packChoice.append(option);
  }

  el('#zoek').addEventListener('input', (e) => { state.search = e.target.value.trim(); draw(); });
  packChoice.addEventListener('change', (e) => { state.pack = e.target.value; draw(); });
  el('#filter-staat').addEventListener('change', (e) => { state.state = e.target.value; draw(); });
  el('#filter-reden')?.addEventListener('change', (e) => { state.reason = e.target.value; draw(); });
  el('#groepering').addEventListener('change', (e) => { state.grouping = e.target.value; draw(); });
  el('#sortering').addEventListener('change', (e) => { state.sorting = e.target.value; draw(); });
  el('#alles-wis').addEventListener('click', () => {
    state.search = '';
    state.pack = '';
    state.state = '';
    state.reason = '';
    el('#zoek').value = '';
    packChoice.value = '';
    el('#filter-staat').value = '';
    if (el('#filter-reden')) el('#filter-reden').value = '';
    draw();
  });

  const selectButton = el('#kiesmodus');
  selectButton.addEventListener('click', () => {
    selectMode = !selectMode;
    selectButton.setAttribute('aria-pressed', String(selectMode));
    document.body.classList.toggle('kiesmodus', selectMode);
  });

  const panel = el('#paneel');
  const cardUnder = (x, y) => document.elementFromPoint(x, y)?.closest('.kaart-houder[data-pad]');

  panel.addEventListener('pointerdown', (e) => {
    if (!selectMode || e.button !== 0) return;
    const holder = e.target.closest('.kaart-houder[data-pad]');
    if (!holder) return;
    swipe = { on: !chosenPaths.has(holder.dataset.pad), done: new Set() };
    panel.setPointerCapture(e.pointerId);
  });

  panel.addEventListener('pointermove', (e) => {
    if (!swipe) return;
    const holder = cardUnder(e.clientX, e.clientY);
    if (!holder || swipe.done.has(holder.dataset.pad)) return;
    swipe.done.add(holder.dataset.pad);
    setSelection(cardsPerPath.get(holder.dataset.pad)?.[0]?.paths ?? [holder.dataset.pad], swipe.on);
  });

  for (const name of ['pointerup', 'pointercancel']) {
    panel.addEventListener(name, () => { swipe = null; });
  }

  const lightButton = el('#licht');
  lightButton.addEventListener('click', () => {
    flatMode.on = !flatMode.on;
    lightButton.setAttribute('aria-pressed', String(flatMode.on));
    for (const card of cards) {
      delete card.box.dataset.momentopname;
      const viewer = card.box.querySelector('model-viewer');
      if (viewer) setLighting(viewer, '0.6');
      else if (card.box.querySelector('img')) card.box.replaceChildren();
    }
    for (const viewer of document.querySelectorAll('.detail-viewer model-viewer')) setLighting(viewer, '0.7');
  });

  el('#wire')?.addEventListener('click', (e) => {
    wireMode.on = !wireMode.on;
    e.currentTarget.setAttribute('aria-pressed', String(wireMode.on));
    for (const card of cards) {
      delete card.box.dataset.momentopname;
      const viewer = card.box.querySelector('model-viewer');
      if (viewer) setWire(viewer);
      else if (card.box.querySelector('img')) card.box.replaceChildren();
    }
    for (const viewer of document.querySelectorAll('.detail-viewer model-viewer')) setWire(viewer);
  });

  draw();
}

start().catch((error) => {
  el('#leeg').hidden = false;
  el('#leeg').textContent = `Could not load: ${error.message}`;
  el('#samenvatting').textContent = 'Could not load the list.';
  console.error(error);
});
