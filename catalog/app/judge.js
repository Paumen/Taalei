import { renderTagEditor, effectiveKind } from './tag-edits.js?v=0ccabc703b';
import { makeChipStrip, layoutChips, syncChips, showChipState, chipName, nextState } from './chiprij.js?v=c7da4f8893';
import { colorSwatches, setBands } from './color-edits.js?v=c68968c7cb';
import { renderCommentBox } from './comments.js?v=de26226438';
import { isFlagged, setFlag } from './flags.js?v=17e3ca31f9';
import { setPageParts, downloadExtract, staged } from './extract.js?v=45708568a5';
import { counts, clearAll, setCatalog } from './feedback-store.js?v=25ea3ed013';
import { startSync, syncNote } from './sync.js?v=4540ae4abc';
import { stamped } from './stamps.js?v=04e3ee3113';
import { loadWords, makeSearch } from './search.js?v=61a935ceea';
import {
  number, longest, kindParent, kindChain, dimensions, meta,
  SIZE_CLASSES, LINT_LEVELS, LINT_CHECKS, TAG_TYPES, lintLevels, lintChecks, lintText, lintPlain, lintView,
  withParents, collectColors, hydrate, WORKFILES, modelUrl, flatMode, setLighting, wireMode, setWire,
  trackLook, viewOf, copyWithFeedback, readStore, writeStore,
} from './shared.js?v=fb26cf81a6';
import './bouwstempel.js?v=0e048a157f';

const el = (sel) => document.querySelector(sel);

const make = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const CATALOG_VERDICTS = [
  { id: 'ok', name: 'OK', tone: 'ok', unflags: true },
  { id: 'fix', name: 'Fix', tone: 'fix', reasons: ['Shape', 'Colour', 'Size', 'Tags', 'Too thin', 'Remove'] },
  { id: 'later', name: 'Later', tone: 'later' },
];

const OUTSIDE_VERDICTS = [
  { id: 'add', name: 'Add', tone: 'ok' },
  { id: 'style', name: 'Wrong style', tone: 'fix' },
  { id: 'duplicate', name: 'Duplicate', tone: 'fix' },
  { id: 'later', name: 'Later', tone: 'later' },
];

const SOURCES = {
  catalog: { file: '../build/catalog.json', verdicts: CATALOG_VERDICTS },
  tbd: { file: '../build/tbd.json', name: 'TBD', verdicts: OUTSIDE_VERDICTS },
  reject: { file: '../build/reject.json', name: 'Rejects', verdicts: OUTSIDE_VERDICTS },
  npc: { file: '../build/npc.json', name: 'NPCs', verdicts: OUTSIDE_VERDICTS },
};

const params = new URLSearchParams(location.search);
const sourceId = params.get('source') in SOURCES ? params.get('source') : 'catalog';
const source = SOURCES[sourceId];
const kitParam = params.get('kit')?.trim() || null;
const listParam = params.get('list')?.trim().replace(/[^a-z0-9-]/gi, '') || null;
const idsParam = (params.get('ids') ?? '').split(',').map((id) => id.trim()).filter(Boolean);
const verdictOf = new Map(source.verdicts.map((v) => [v.id, v]));

const STORAGE_KEY = ['taalei-judge-v1', sourceId, listParam && `list-${listParam}`, idsParam.length && `ids-${idsParam.join(',')}`]
  .filter(Boolean).join('-');

const FIELDS = ['checks', 'lint', 'kinds', 'kits', 'sizes', 'colors', 'tags'];
const NEEDS_ALL = new Set(['kinds', 'tags']);
const NO_KIND = '_none';

const stored = readStore(STORAGE_KEY);
const state = {
  tab: stored.tab ?? 'all',
  search: stored.search ?? '',
  noRecolours: Boolean(stored.noRecolours),
  seed: stored.seed ?? 0,
  filters: Object.fromEntries(FIELDS.map((f) => [f, stored.filters?.[f] ?? {}])),
  verdicts: stored.verdicts ?? {},
};

let models = [];
let byId = new Map();
let kits = new Map();
let tags = new Map();
let bands = [];
let searchModels = null;
let hits = null;
let limits = {};
let longestKinds = new Set();
const parentOf = new Map();
const listEntries = new Map();
const tagCache = new Map();

let list = [];
let current = null;
let panel = null;
const visited = [];

const save = () => writeStore(STORAGE_KEY, state);

const tagName = (id) => tags.get(id)?.name ?? id;
const kindLabel = (id) => kindChain(id).map(tagName).join(' › ');

const tagsOf = (m) => {
  if (!tagCache.has(m.id)) tagCache.set(m.id, withParents(m.tags ?? [], parentOf));
  return tagCache.get(m.id);
};

const valuesOf = {
  checks: lintChecks,
  lint: lintLevels,
  kinds: (m) => (m.kind ? kindChain(m.kind) : [NO_KIND]),
  kits: (m) => [m.group],
  sizes: (m) => (m.size ? [m.size] : []),
  colors: (m) => m.colors ?? [],
  tags: tagsOf,
};

const TABS = [
  { id: 'all', name: 'All', has: () => true },
  { id: 'lint', name: 'Lint', has: (m) => m.lint?.length > 0, empty: 'No lint findings.' },
  {
    id: 'flagged', name: 'Flagged', has: (m) => isFlagged(m.id) || Boolean(state.verdicts[m.id]?.flag),
    empty: 'No flagged models in this browser. Flag one on the Catalog page and it shows up here.',
  },
];
const activeTab = () => TABS.find((t) => t.id === state.tab) ?? TABS[0];

const keysWith = (own, value) => Object.keys(own).filter((id) => own[id] === value);

function passes(mine, own, field) {
  let only = keysWith(own, 'only');
  if (field === 'kinds') only = only.filter((k) => !only.some((o) => o.startsWith(`${k}-`)));
  if (only.length && !(NEEDS_ALL.has(field) ? only.every((id) => mine.includes(id)) : only.some((id) => mine.includes(id)))) return false;
  return !keysWith(own, 'not').some((id) => mine.includes(id));
}

function matches(model) {
  if (state.noRecolours && model.recolourOf) return false;
  for (const field of FIELDS) if (!passes(valuesOf[field](model), state.filters[field], field)) return false;
  return !hits || hits.scores.has(model.id);
}

const filterCount = () =>
  FIELDS.reduce((n, f) => n + Object.keys(state.filters[f]).length, 0) + Number(Boolean(state.search)) + Number(state.noRecolours);

function scramble(id) {
  let hash = state.seed;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return (hash ^ (hash >>> 13)) >>> 0;
}

const lintRank = (m) => `${m.lint.some((f) => f.level === 'error') ? 0 : 1} ${m.lint[0].check} ${m.kind ?? ''}`;

function buildList() {
  hits = searchModels(state.search);
  const tab = activeTab();
  const chosen = models.filter((m) => tab.has(m) && matches(m));
  const sortBy = state.seed ? (m) => scramble(m.id) : tab.id === 'lint' ? lintRank : null;
  if (sortBy) {
    const rank = new Map(chosen.map((m) => [m.id, sortBy(m)]));
    chosen.sort((a, b) => (rank.get(a.id) < rank.get(b.id) ? -1 : rank.get(a.id) > rank.get(b.id) ? 1 : 0));
  }
  list = chosen.map((m) => m.id);
}

function nextOpen(from = current) {
  const start = list.indexOf(from) + 1;
  const order = [...list.slice(start), ...list.slice(0, start)];
  return order.find((id) => id !== from && !state.verdicts[id]) ?? null;
}

function drawTabs() {
  const box = el('#tabs');
  if (sourceId !== 'catalog') {
    box.replaceChildren(make('span', { className: 'tab' }, `${source.name} `, make('small', { textContent: number.format(models.length) })));
    return;
  }
  box.replaceChildren(...TABS.map((tab) => {
    const button = make('button', { type: 'button', className: 'tab' }, `${tab.name} `,
      make('small', { textContent: number.format(models.filter(tab.has).length) }));
    button.setAttribute('aria-pressed', String(tab.id === activeTab().id));
    button.addEventListener('click', () => {
      state.tab = tab.id;
      save();
      restart();
      show(el('#filter').hidden ? 'deck' : 'filter');
    });
    return button;
  }));
}

function drawToolbar() {
  drawTabs();
  const filters = filterCount();
  el('#open-filter').textContent = filters ? `Filter · ${filters}` : 'Filter';
  const judged = Object.keys(state.verdicts).length;
  el('#open-results').textContent = judged ? `Results · ${number.format(judged)}` : 'Results';
}

function restart() {
  buildList();
  visited.length = 0;
  panel = null;
  current = nextOpen(null) ?? list[0] ?? null;
}

function show(screen) {
  const empty = screen === 'deck' && !current;
  el('#deck').hidden = screen !== 'deck' || empty;
  el('#filter').hidden = screen !== 'filter';
  el('#results').hidden = screen !== 'results';
  el('#notice').hidden = !empty;
  if (empty) el('#notice').textContent = filterCount() ? 'No models match the filter.' : activeTab().empty ?? 'No models here.';
  el('#open-filter').setAttribute('aria-pressed', String(screen === 'filter'));
  el('#open-results').setAttribute('aria-pressed', String(screen === 'results'));
  drawToolbar();
  if (screen === 'deck' && current) drawModel();
  if (screen === 'filter') openFilter();
  if (screen === 'results') drawResults();
}

function goTo(id, { remember = true } = {}) {
  if (remember && current && current !== id) visited.push(current);
  current = id;
  panel = null;
  show('deck');
}

function stepBack() {
  const last = visited.pop();
  const at = list.indexOf(current);
  const id = last ?? list[at - 1];
  if (id) goTo(id, { remember: false });
}

function stepOn() {
  const id = list[list.indexOf(current) + 1] ?? list[0];
  if (id && id !== current) goTo(id);
}

function advance() {
  const id = nextOpen();
  if (id) goTo(id);
  else show('results');
}

function setVerdict(id, verdict) {
  const before = state.verdicts[id];
  const flag = before?.flag || isFlagged(id);
  if (before?.flag && !verdict?.unflags) setFlag(id, true);
  if (verdict) {
    const removed = Boolean(verdict.unflags && flag);
    if (removed) setFlag(id, false);
    state.verdicts[id] = { v: verdict.id, hash: byId.get(id).hash, ...(verdict.reasons ? { reasons: [] } : {}), ...(removed ? { flag: true } : {}) };
  } else delete state.verdicts[id];
  save();
}

function judge(verdict) {
  const own = state.verdicts[current];
  if (own?.v === verdict.id) {
    setVerdict(current, null);
    panel = null;
    show('deck');
    return;
  }
  setVerdict(current, verdict);
  if (verdict.reasons) {
    panel = 'fix';
    drawToolbar();
    drawControls();
  } else advance();
}

function touch(id) {
  if (!state.verdicts[id]?.sent) return;
  delete state.verdicts[id].sent;
  save();
}

function makeViewer(model, src) {
  const viewer = document.createElement('model-viewer');
  viewer.src = src;
  viewer.alt = `3D model ${model.name}`;
  viewer.setAttribute('camera-controls', '');
  viewer.setAttribute('camera-orbit', '35deg 68deg auto');
  viewer.setAttribute('shadow-softness', '0.9');
  viewer.setAttribute('interaction-prompt', 'none');
  viewer.setAttribute('loading', 'eager');
  setLighting(viewer);
  setWire(viewer);
  viewer.addEventListener('error', () => {
    viewer.replaceWith(make('p', { className: 'notice', textContent: 'This model could not be loaded.' }));
  }, { once: true });
  return viewer;
}

const copyCamera = (from, to) => {
  to.cameraOrbit = from.getCameraOrbit().toString();
  to.cameraTarget = from.getCameraTarget().toString();
  to.fieldOfView = `${from.getFieldOfView()}deg`;
  to.jumpCameraToGoal();
};

function linkViewers(before, after) {
  for (const [from, to] of [[before, after], [after, before]]) {
    from.addEventListener('camera-change', (e) => {
      if (e.detail.source === 'user-interaction') copyCamera(from, to);
    });
  }
  const loaded = (v) => new Promise((ok) => v.addEventListener('load', ok, { once: true }));
  Promise.all([loaded(before), loaded(after)]).then(() => {
    const size = (v) => { const d = v.getDimensions(); return Math.max(d.x, d.y, d.z); };
    if (size(before) >= size(after)) copyCamera(before, after);
    else copyCamera(after, before);
  });
}

const mainViewer = () => el('#viewer model-viewer:last-of-type, #viewer .pane:last-child model-viewer');

let onLook = null;

function drawViewer(model) {
  const box = el('#viewer');
  if (box.dataset.id === model.id) return;
  box.dataset.id = model.id;
  const viewer = makeViewer(model, modelUrl(model));
  trackLook(viewer, () => onLook?.());
  const before = listEntries.get(model.id)?.before;
  if (before) {
    const old = makeViewer(model, `../data/lists/${before}`);
    linkViewers(old, viewer);
    box.replaceChildren(
      make('div', { className: 'pane' }, old, make('span', { textContent: 'Before' })),
      make('div', { className: 'pane' }, viewer, make('span', { textContent: 'After' })),
    );
  } else box.replaceChildren(viewer);

  const next = nextOpen();
  if (next) fetch(modelUrl(byId.get(next))).catch(() => {});
}

function lookFrom(view) {
  const [azimuth, elevation] = view.split('/').map(Number);
  for (const viewer of document.querySelectorAll('#viewer model-viewer')) {
    viewer.cameraOrbit = `${azimuth}deg ${90 - elevation}deg auto`;
    viewer.setAttribute('min-camera-orbit', 'auto 0deg auto');
    viewer.setAttribute('max-camera-orbit', 'auto 180deg auto');
  }
}

function drawFacts(model) {
  const lines = [];
  const entry = listEntries.get(model.id);
  if (entry?.note) lines.push(make('p', { textContent: entry.note }));
  if (entry?.kind) lines.push(make('p', { textContent: `Kind: ${entry.kind.map((k) => (k ? tagName(k) : '—')).join(' → ')}` }));
  if (entry?.tags) {
    lines.push(make('p', { textContent: `Tags: ${[...entry.tags.add.map((t) => `+${tagName(t)}`), ...entry.tags.remove.map((t) => `−${tagName(t)}`)].join(' ')}` }));
  }
  if (model.reason) lines.push(make('p', { textContent: `Turned down: ${model.reason}` }));
  for (const finding of model.lint ?? []) {
    const line = make('p', { className: `lint lint-${finding.level}`, title: lintText(finding) }, make('span', { textContent: lintPlain(finding) }));
    const view = lintView(finding);
    if (view) {
      const button = make('button', { type: 'button', className: 'btn', textContent: 'Show me' });
      button.addEventListener('click', () => lookFrom(view));
      line.append(button);
    }
    lines.push(line);
  }
  if (model.lint?.some((f) => f.check === 'size')) lines.push(scaleDrawing(model));
  el('#facts').replaceChildren(...lines);
}

function scaleDrawing(model) {
  const canvas = make('canvas', { width: 900, height: 240 });
  const box = make('div', { className: 'judge-scale' }, canvas);
  drawScale(model, canvas).catch((error) => {
    console.error(error);
    box.remove();
  });
  return box;
}

async function drawScale(model, canvas) {
  const { drawFamily } = await import('./scale-draw.js?v=1197598ebf');
  const scaleTag = (model.tags ?? []).find((t) => t.startsWith('scale-'));
  const own = (scaleTag && limits[`${model.kind} ${scaleTag}`]) ?? limits[model.kind] ?? {};
  const long = longest(model);
  const reach = Math.max(long, ...Object.values(own).filter((v) => v <= long * 4));
  await drawFamily({
    slug: model.kind,
    name: model.kind,
    limits: own,
    byLongest: longestKinds.has(model.kind) || undefined,
    rulerHeight: Math.max(0.2, Math.ceil((reach * 1.25) / 0.2) * 0.2),
    rowWidth: Math.max(model.wdh[0] * 4, reach * 1.1),
    items: [{ slug: model.kit, model: model.name, wdh: model.wdh, tags: model.tags, path: model.path, hash: model.hash }],
  }, canvas, canvas.width);
}

const originOf = (model) => {
  const kind = effectiveKind(model, tags) ?? model.kind;
  return [kits.get(model.group)?.name ?? model.group, kind && tagName(kind)].filter(Boolean).join(' · ');
};

function noteBox(model) {
  const box = make('div');
  const { showView } = renderCommentBox(box, model, {
    readView: () => viewOf(mainViewer()),
    onChange: () => touch(model.id),
  });
  onLook = showView;
  return box;
}

function fixPanel(model) {
  const own = state.verdicts[model.id];
  const reasons = make('div', { className: 'reasons' });
  for (const reason of verdictOf.get(own.v).reasons) {
    const chip = make('button', { type: 'button', className: 'btn', textContent: reason });
    chip.setAttribute('aria-pressed', String(own.reasons.includes(reason)));
    chip.addEventListener('click', () => {
      const on = !own.reasons.includes(reason);
      own.reasons = on ? [...own.reasons, reason] : own.reasons.filter((r) => r !== reason);
      chip.setAttribute('aria-pressed', String(on));
      delete own.sent;
      save();
    });
    reasons.append(chip);
  }
  const next = make('button', { type: 'button', className: 'btn primary', textContent: 'Next' });
  next.addEventListener('click', advance);
  return [reasons, make('div', { className: 'note-row' }, noteBox(model), next)];
}

function editPanel(model) {
  const editor = make('div', { className: 'judge-tags' });
  renderTagEditor(editor, model, tags, {
    compact: true,
    allScale: true,
    onChange: () => { el('#model-origin').textContent = originOf(model); },
  });
  const colours = colorSwatches(model);
  return [...(colours ? [colours] : []), editor, noteBox(model)];
}

function drawControls() {
  const model = byId.get(current);
  const own = state.verdicts[current];
  const done = list.filter((id) => state.verdicts[id]).length;
  el('#count').textContent = `${number.format(done)} of ${number.format(list.length)} judged`;
  el('#progress-fill').style.width = `${list.length ? (done / list.length) * 100 : 0}%`;
  if (!panel && verdictOf.get(own?.v)?.reasons) panel = 'fix';
  if (panel === 'fix' && !verdictOf.get(own?.v)?.reasons) panel = null;

  el('#edit').hidden = sourceId !== 'catalog';
  el('#edit').setAttribute('aria-pressed', String(panel === 'edit'));
  onLook = null;
  el('#panel').hidden = !panel;
  el('#panel').replaceChildren(...(panel === 'fix' ? fixPanel(model) : panel === 'edit' ? editPanel(model) : []));

  el('#verdicts').replaceChildren(...source.verdicts.map((verdict) => {
    const button = make('button', { type: 'button', className: 'verdict', textContent: verdict.name });
    button.dataset.tone = verdict.tone;
    button.setAttribute('aria-pressed', String(own?.v === verdict.id));
    button.addEventListener('click', () => judge(verdict));
    return button;
  }));
}

function drawModel() {
  const model = byId.get(current);
  drawViewer(model);
  el('#model-name').textContent = model.name;
  el('#model-name').title = [model.path, model.kind && kindLabel(model.kind), dimensions(model.wdh), `${number.format(model.tris)} triangles`].filter(Boolean).join('\n');
  el('#model-origin').textContent = originOf(model);
  el('#back').disabled = !visited.length && list.indexOf(current) < 1;
  el('#skip').disabled = list.length < 2;
  drawFacts(model);
  drawControls();
}

let chips = [];
let filterTab = null;

function filterItems() {
  const inTab = models.filter(activeTab().has);
  const counts = Object.fromEntries(FIELDS.map((f) => [f, new Map()]));
  for (const model of inTab) {
    for (const field of FIELDS) {
      for (const id of valuesOf[field](model)) counts[field].set(id, (counts[field].get(id) ?? 0) + 1);
    }
  }
  const used = (field, items) => items.map((i) => ({ ...i, count: counts[field].get(i.id) ?? 0 })).filter((i) => i.count > 0);
  const tagItems = (type) => used('tags', [...tags.values()]
    .filter((t) => (t.type ?? 'tag') === type)
    .map((t) => ({ id: t.id, name: chipName(t), full: t.name, hint: t.description, parent: t.parent ?? null })));
  return {
    colors: collectColors(inTab, new Map(bands.map((b) => [b.hex, b.name]))),
    rows: [
      ['checks', 'Lint check', used('checks', LINT_CHECKS)],
      ['lint', 'Lint level', used('lint', LINT_LEVELS)],
      ['kinds', 'Kind', used('kinds', [
        ...[...tags.values()].filter((t) => t.type === 'kind')
          .map((t) => ({ id: t.id, name: chipName(t), full: t.name, hint: t.description, parent: kindParent(t.id) })),
        ...(tags.size ? [{ id: NO_KIND, name: 'No kind' }] : []),
      ])],
      ['kits', 'Kit', used('kits', [...kits.values()].map((k) => ({ id: k.slug, name: (k.name ?? k.slug).replace(/\s+Kit$/, '') })))],
      ['sizes', 'Size', used('sizes', SIZE_CLASSES.map((s) => ({ id: s.id, name: s.sign, hint: s.hint })))],
      ...TAG_TYPES.map(({ type, head }) => ['tags', head, tagItems(type)]),
    ],
  };
}

function rotateFilter(field, id, button) {
  const next = nextState(state.filters[field][id]);
  if (next) state.filters[field][id] = next;
  else delete state.filters[field][id];
  showChipState(button, next);
  filtersChanged();
}

function filterGroup(head, field, ids) {
  const picked = make('small');
  const body = make('div');
  const group = make('details', { className: 'filter-group' }, make('summary', {}, head, picked), body);
  group.update = () => {
    const names = Object.entries(state.filters[field]).filter(([id]) => ids.has(id))
      .map(([id, value]) => `${value === 'not' ? 'not ' : ''}${ids.get(id)}`);
    picked.textContent = names.join(', ');
  };
  group.addEventListener('toggle', () => { if (group.open) layoutChips(chips); });
  el('#filter-rows').append(group);
  return body;
}

function buildFilterRows() {
  el('#filter-rows').replaceChildren();
  chips = [];
  const { colors, rows } = filterItems();
  for (const [field, head, items] of rows) {
    if (!items.length) continue;
    const body = filterGroup(head, field, new Map(items.map((i) => [i.id, i.full ?? i.name])));
    const strip = makeChipStrip({
      label: `Filter by ${head.toLowerCase()}`,
      items,
      container: body,
      byCount: field === 'kits' || field === 'tags',
      hideEmpty: true,
      stateOf: (id) => state.filters[field][id],
      onPick: (id, button) => rotateFilter(field, id, button),
    });
    for (const chip of strip.chips) chip.field = field;
    chips.push(...strip.chips);
  }
  if (colors.length) {
    const body = filterGroup('Colour', 'colors', new Map(colors.map((c) => [c.hex, c.name])));
    body.className = 'swatches';
    for (const color of colors) {
      const button = make('button', { type: 'button', className: 'staal', title: `${color.name} — ${color.count} models` });
      button.style.setProperty('--staal-kleur', color.hex);
      button.setAttribute('aria-label', button.title);
      showChipState(button, state.filters.colors[color.hex]);
      button.addEventListener('click', () => rotateFilter('colors', color.hex, button));
      body.append(button);
    }
  }
}

function filtersChanged() {
  syncChips(chips, {
    stateOf: (id, chip) => state.filters[chip.field][id],
    onHide: (chip) => { delete state.filters[chip.field][chip.id]; },
  });
  layoutChips(chips);
  for (const group of document.querySelectorAll('.filter-group')) group.update();
  save();
  restart();
  drawToolbar();
  el('#close-filter').textContent = `Judge ${number.format(list.length)} model${list.length === 1 ? '' : 's'}`;
  el('#close-filter').disabled = !list.length;
  el('#random').setAttribute('aria-pressed', String(Boolean(state.seed)));
  el('#no-recolours').setAttribute('aria-pressed', String(state.noRecolours));
}

function openFilter() {
  if (filterTab !== state.tab) {
    filterTab = state.tab;
    buildFilterRows();
  }
  el('#search').value = state.search;
  filtersChanged();
}

const commentLine = (id, { comments = {}, views = {} }) =>
  (comments[id] ? `"${comments[id].replace(/\s+/g, ' ')}"${views[id]?.view ? ` (view ${views[id].view}${views[id].zoom > 1.3 ? `, ${views[id].zoom}× in` : ''})` : ''}` : '');

const reasonsFirst = [...source.verdicts].sort((a, b) => Number(Boolean(b.reasons)) - Number(Boolean(a.reasons)));

const judgedBy = (verdict) => Object.entries(state.verdicts).filter(([, own]) => own.v === verdict.id);

const scopeName = () => [source.name ?? 'Catalog', listParam && `list ${listParam}`, idsParam.length && 'chosen models', kitParam && `kit ${kitParam}`]
  .filter(Boolean).join(', ');

function resultLine(id, own, extra) {
  return [
    own.reasons?.map((r) => r.toLowerCase()).join(', '),
    (byId.get(id).lint ?? []).map(lintText).join('; '),
    commentLine(id, extra),
  ].filter(Boolean).join(' — ');
}

function handover() {
  const extra = staged();
  const fresh = Object.values(state.verdicts).some((own) => !own.sent);
  const out = [`Judge verdicts — ${scopeName()} (version ${meta('catalogus-versie')})`];
  for (const verdict of reasonsFirst) {
    const own = judgedBy(verdict).filter(([, v]) => !fresh || !v.sent);
    if (!own.length) continue;
    out.push('', `${verdict.name.toUpperCase()} (${own.length})`);
    for (const [id, v] of own) {
      const line = resultLine(id, v, extra);
      out.push(line ? `${id} — ${line}` : id);
    }
  }
  const loose = Object.keys(extra.comments ?? {}).filter((id) => !state.verdicts[id]);
  if (loose.length) out.push('', 'COMMENTS', ...loose.map((id) => `${id} — ${commentLine(id, extra)}`));
  if (extra.tags) {
    out.push('', 'TAG EDITS');
    for (const [tag, edit] of Object.entries(extra.tags)) {
      if (edit.add.length) out.push(`+${tag}: ${edit.add.join(', ')}`);
      if (edit.remove.length) out.push(`-${tag}: ${edit.remove.join(', ')}`);
    }
  }
  if (extra.colours) {
    out.push('', 'COLOUR MARKS');
    for (const [id, marks] of Object.entries(extra.colours)) {
      out.push(`${id}: ${Object.entries(marks).map(([hex, mark]) => `${hex} ${mark}`).join(', ')}`);
    }
  }
  return out.join('\n');
}

function markSent() {
  for (const own of Object.values(state.verdicts)) own.sent = true;
  save();
  drawResults();
}

function drawResults() {
  const extra = staged();
  const own = Object.values(state.verdicts);
  const open = own.filter((v) => !v.sent).length;
  const others = counts();
  const nothing = !own.length && !others.length;
  el('#results-note').textContent = nothing
    ? 'Nothing judged yet.'
    : [
      own.length && (open === own.length ? `${number.format(open)} judged` : `${number.format(open)} new, ${number.format(own.length - open)} already handed over`),
      ...others,
    ].filter(Boolean).join(' · ');
  for (const id of ['#copy', '#download', '#clear']) el(id).disabled = nothing;

  el('#results-lists').replaceChildren(...reasonsFirst.filter((v) => judgedBy(v).length).map((verdict) => {
    const rows = judgedBy(verdict);
    const group = make('details', { className: 'result-group', open: verdict.tone !== 'ok' },
      make('summary', {}, verdict.name, make('small', { textContent: number.format(rows.length) })));
    group.dataset.tone = verdict.tone;
    for (const [id, v] of rows) {
      const line = [
        v.reasons?.join(', '), (byId.get(id).lint ?? []).map(lintPlain).join('; '), commentLine(id, extra), v.sent && 'handed over',
      ].filter(Boolean).join(' · ');
      const row = make('button', { type: 'button', className: 'result' }, id, ...(line ? [make('small', { textContent: line })] : []));
      row.addEventListener('click', () => goTo(id));
      group.append(row);
    }
    return group;
  }));
}

const judgeSection = () => ({
  judge: {
    scope: scopeName(),
    verdicts: Object.entries(state.verdicts).map(([id, own]) => {
      const model = byId.get(id);
      return { id, path: model.path, kind: model.kind ?? null, verdict: own.v, reasons: own.reasons ?? [], lint: model.lint ?? [] };
    }),
  },
});

function bind() {
  el('#open-filter').addEventListener('click', () => show(el('#filter').hidden ? 'filter' : 'deck'));
  el('#open-results').addEventListener('click', () => show(el('#results').hidden ? 'results' : 'deck'));
  el('#close-filter').addEventListener('click', () => show('deck'));
  el('#back').addEventListener('click', stepBack);
  el('#skip').addEventListener('click', stepOn);
  el('#edit').addEventListener('click', () => {
    panel = panel === 'edit' ? null : 'edit';
    drawControls();
  });

  for (const [id, mode, apply] of [['#flat', flatMode, setLighting], ['#wire', wireMode, setWire]]) {
    el(id).addEventListener('click', () => {
      mode.on = !mode.on;
      el(id).setAttribute('aria-pressed', String(mode.on));
      for (const viewer of document.querySelectorAll('model-viewer')) apply(viewer);
    });
  }

  el('#search').addEventListener('input', () => {
    state.search = el('#search').value.trim();
    filtersChanged();
  });
  el('#random').addEventListener('click', () => {
    state.seed = state.seed ? 0 : 1 + Math.floor(Math.random() * 1e9);
    filtersChanged();
  });
  el('#no-recolours').addEventListener('click', () => {
    state.noRecolours = !state.noRecolours;
    filtersChanged();
  });
  el('#clear-filter').addEventListener('click', () => {
    for (const field of FIELDS) state.filters[field] = {};
    Object.assign(state, { search: '', noRecolours: false, seed: 0 });
    filterTab = null;
    openFilter();
  });

  el('#copy').addEventListener('click', async (e) => {
    if (await copyWithFeedback(handover(), e.currentTarget)) markSent();
  });
  el('#download').addEventListener('click', () => {
    downloadExtract();
    markSent();
  });
  el('#clear').addEventListener('click', () => {
    if (!confirm(`Clear all verdicts here, plus every comment, tag edit and colour mark ${syncNote()}? Judged models come back in the list.`)) return;
    state.verdicts = {};
    save();
    clearAll();
    restart();
    show('results');
  });

  addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      show(el('#deck').hidden ? 'deck' : 'results');
      return;
    }
    if (el('#deck').hidden) return;
    const verdict = source.verdicts[Number(e.key) - 1];
    if (verdict) judge(verdict);
    else if (e.key === 'n' && panel === 'fix') advance();
    else if (e.target.closest('model-viewer')) return;
    else if (e.key === 'ArrowLeft') stepBack();
    else if (e.key === 'ArrowRight') stepOn();
  });
}

async function readList() {
  if (!listParam) return;
  const response = await fetch(`../data/lists/${listParam}.json`, { cache: 'no-store' });
  if (!response.ok) throw new Error(`no list ${listParam}`);
  for (const entry of await response.json()) {
    if (typeof entry === 'string') listEntries.set(entry, {});
    else listEntries.set(entry.id, entry);
  }
}

async function start() {
  const [response] = await Promise.all([fetch(stamped(source.file)), readList(), loadWords()]);
  if (!response.ok) throw new Error(`${source.file} not found (${response.status})`);
  const data = await response.json();
  for (const model of data.models) hydrate(model, data.modelPath ?? WORKFILES);

  const wanted = listParam || idsParam.length ? new Set([...listEntries.keys(), ...idsParam]) : null;
  models = data.models.filter((m) => (!wanted || wanted.has(m.id)) && (!kitParam || m.group === kitParam));
  byId = new Map(data.models.map((m) => [m.id, m]));
  kits = new Map(data.kits.map((k) => [k.slug, k]));
  tags = new Map((data.tags ?? []).map((t) => [t.id, t]));
  bands = data.bands ?? [];
  searchModels = makeSearch(models, { tags, kits, bands });
  limits = data.limits ?? {};
  longestKinds = new Set(data.byLongest ?? []);
  setBands(bands);
  setCatalog(data.models, [...tags.values()]);
  for (const tag of tags.values()) if (tag.parent) parentOf.set(tag.id, tag.parent);

  for (const [id, own] of Object.entries(state.verdicts)) {
    if (!verdictOf.has(own.v) || byId.get(id)?.hash !== own.hash) delete state.verdicts[id];
  }
  if (wanted || sourceId !== 'catalog') state.tab = 'all';
  if (TABS.some((t) => t.id === params.get('tab'))) state.tab = params.get('tab');

  setPageParts(judgeSection);
  startSync();
  bind();
  restart();
  show('deck');
}

start().catch((error) => {
  el('#notice').hidden = false;
  el('#notice').textContent = `Could not load the models: ${error.message}`;
  console.error(error);
});
