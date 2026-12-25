import { kindIcon } from './kind-icons.js?v=7351ae6792';
import { nextState } from './chiprij.js?v=bd813a7d96';
import { isFlagged } from './flags.js?v=2fe8c512a7';
import {
  number, kindParent, kindChain, SIZE_CLASSES, LINT_LEVELS, LINT_CHECKS, lintLevels, lintChecks,
  withParents, readStore, writeStore,
} from './shared.js?v=edd6e6cbc6';

const NO_KIND = '_zonder';
const DEFAULT_PICKS = [['kind|specials', 'not']];
const PER_ROW = { min: 2, max: 12 };

export const SORTS = {
  name: { name: 'Name', first: 'asc', asc: 'A to Z', desc: 'Z to A' },
  size: { name: 'Size', of: (m) => Math.max(...m.wdh), first: 'desc', asc: 'Smallest first', desc: 'Largest first' },
  tris: { name: 'Triangles', of: (m) => m.tris },
  tpu: { name: 'Triangles per unit', of: (m) => m.tpu },
  bytes: { name: 'File size', of: (m) => m.bytes, asc: 'Smallest first', desc: 'Largest first' },
  vtx: { name: 'Vertices', of: (m) => m.vtx, style: true },
  facet: { name: 'Facet size', of: (m) => m.avgTri, asc: 'Finest first', desc: 'Biggest first', style: true },
  edge: { name: 'Shortest edge', of: (m) => m.minEdge, first: 'asc', asc: 'Shortest first', desc: 'Longest first', style: true },
  angle: { name: 'On-angle', of: (m) => m.anglePct, asc: 'Least first', desc: 'Most first', style: true },
  thick: { name: 'Thickness for its kind', of: (m) => m.thickRel, first: 'asc', asc: 'Thinnest first', desc: 'Chunkiest first', style: true },
  bands: { name: 'Colour bands', of: (m) => m.bands, style: true },
  mats: { name: 'Materials', of: (m) => m.mat, style: true },
  grid: { name: 'On grid', of: (m) => Number(Boolean(m.gridMod)), first: 'asc', asc: 'Off-grid first', desc: 'On-grid first', style: true },
  ground: { name: 'Grounded', of: (m) => Number(Boolean(m.grounded)), first: 'asc', asc: 'Not grounded first', desc: 'Grounded first', style: true },
  center: { name: 'Centered', of: (m) => Number(Boolean(m.centered)), first: 'asc', asc: 'Off-center first', desc: 'Centered first', style: true },
};

const GROUPS = { kind: 'Kind', kit: 'Kit', tag: 'Tag', size: 'Size', lint: 'Lint', none: 'None' };

const byName = (a, b) => a.name.localeCompare(b.name, 'en') || a.kit.localeCompare(b.kit);

export function comparator({ key, dir }) {
  const sign = dir === 'desc' ? -1 : 1;
  if (key === 'name') return (a, b) => sign * byName(a, b);
  const { of } = SORTS[key];
  return (a, b) => {
    const x = of(a);
    const y = of(b);
    const noX = !Number.isFinite(x);
    const noY = !Number.isFinite(y);
    if (noX || noY) return noX - noY || byName(a, b);
    return sign * (x - y) || byName(a, b);
  };
}

function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'html') element.innerHTML = value;
    else if (value !== undefined && value !== false) element.setAttribute(key, value);
  }
  element.append(...children.filter((c) => c !== null && c !== undefined));
  return element;
}

const button = (className, props, ...children) => h('button', { type: 'button', class: className, ...props }, ...children);

function makeFacets(catalog, colors) {
  const tags = catalog.tags ?? [];
  const parents = new Map(tags.filter((t) => t.parent).map((t) => [t.id, t.parent]));
  const facetOf = new Map();
  const tagFacet = (id, tab, title, wanted, extra = {}) => {
    const own = tags.filter(wanted);
    for (const t of own) facetOf.set(t.id, id);
    return {
      id, tab, title, any: true,
      own: (m) => withParents(m.tags ?? [], parents).filter((t) => facetOf.get(t) === id),
      options: own.map((t) => ({ id: t.id, name: t.name, hint: t.description, parent: t.parent ?? null })),
      ...extra,
    };
  };
  const attribute = (prefix) => (t) => t.type === 'attribute' && t.id.startsWith(prefix);
  const known = ['storeys-', 'style-', 'grid-', 'scale-'];

  return [
    {
      id: 'kind', tab: 'Kind', title: 'Kind', any: true, keepOrder: true,
      own: (m) => (m.kind ? kindChain(m.kind) : [NO_KIND]),
      options: [
        ...tags.filter((t) => t.type === 'kind').map((t) => ({
          id: t.id, name: t.name, hint: t.description, parent: kindParent(t.id), icon: kindParent(t.id) ? '' : kindIcon(t.id),
        })),
        { id: NO_KIND, name: 'No kind', parent: null },
      ],
    },
    {
      id: 'colour', tab: 'Colour', title: 'Colour', any: true,
      own: (m) => m.colors ?? [],
      options: colors.map((c) => ({ id: c.hex, name: c.name === 'no band' ? c.hex : c.name, hex: c.hex, parent: null })),
    },
    {
      id: 'size', tab: 'Size', title: 'Size', any: true, keepOrder: true,
      own: (m) => [m.size],
      options: SIZE_CLASSES.map((s) => ({ id: s.id, name: s.short, hint: s.hint, parent: null })),
    },
    tagFacet('material', 'Material', 'Material', (t) => t.type === 'material', { any: false }),
    tagFacet('tag', 'Tag', 'Tag', (t) => ['tag', 'tech'].includes(t.type)
      || (t.type === 'attribute' && !known.some((p) => t.id.startsWith(p))), { any: false }),
    {
      id: 'mark', tab: 'Tag', title: 'Marked', any: false, keepOrder: true,
      own: (m) => [...(isFlagged(m.id) ? ['flagged'] : []), ...(m.recolourOf ? ['recolour'] : [])],
      options: [
        { id: 'flagged', name: 'Flagged', hint: 'Models you flagged in this browser', parent: null, always: true },
        { id: 'recolour', name: 'Colour version', hint: 'Models that differ from another only in colour', parent: null },
      ],
    },
    tagFacet('theme', 'Theme', 'Theme', (t) => t.type === 'theme'),
    tagFacet('artist', 'Artist', 'Artist', (t) => t.type === 'artist'),
    {
      id: 'kit', tab: 'Kit', title: 'Kit', any: true,
      own: (m) => [m.group],
      options: catalog.kits.map((k) => ({ id: k.slug, name: k.name, hint: k.note, parent: null })),
    },
    tagFacet('style', 'Building', 'Building style', attribute('style-')),
    tagFacet('storeys', 'Building', 'Storeys', attribute('storeys-'), { keepOrder: true }),
    tagFacet('version', 'Building', 'Version', attribute('scale-')),
    tagFacet('grid', 'Building', 'Grid size', attribute('grid-')),
    {
      id: 'lint', tab: 'Lint', title: 'Lint level', any: true, keepOrder: true,
      own: lintLevels, options: LINT_LEVELS.map((l) => ({ ...l, parent: null })),
    },
    {
      id: 'check', tab: 'Lint', title: 'Lint check', any: true, keepOrder: true,
      own: lintChecks, options: LINT_CHECKS.map((l) => ({ ...l, parent: null })),
    },
  ];
}

export function makeBrowser({ catalog, colors, groupsShown, onChange, onLayout }) {
  const facets = makeFacets(catalog, colors);
  const tabs = [...new Set(facets.map((f) => f.tab))];
  const optionOf = new Map();
  for (const facet of facets) {
    for (const option of facet.options) optionOf.set(`${facet.id}|${option.id}`, { facet, option });
  }

  const picks = new Map(DEFAULT_PICKS);
  let nameText = '';
  const maxDepth = Math.max(1, ...catalog.models.map((m) => (m.kind ? kindChain(m.kind).length : 0)));
  const group = { key: 'kind', depth: maxDepth };
  const sort = { key: 'name', dir: 'asc' };
  let perRow = Number(readStore('catalogus-per-rij').n) || 0;

  let view = null;
  let tab = 'Kind';
  let query = '';
  let owns = new Map();
  let counts = new Map();
  let matched = new Set();

  const ownOf = (model) => {
    let own = owns.get(model);
    if (!own) {
      own = facets.map((f) => f.own(model));
      owns.set(model, own);
    }
    return own;
  };

  const totals = new Map();
  for (const model of catalog.models) {
    ownOf(model).forEach((ids, i) => {
      for (const id of ids) {
        const key = `${facets[i].id}|${id}`;
        totals.set(key, (totals.get(key) ?? 0) + 1);
      }
    });
  }
  for (const facet of facets) {
    facet.options = facet.options.filter((o) => o.always || totals.has(`${facet.id}|${o.id}`));
    if (!facet.keepOrder) {
      facet.options.sort((a, b) => (totals.get(`${facet.id}|${b.id}`) ?? 0) - (totals.get(`${facet.id}|${a.id}`) ?? 0));
    }
    facet.parents = new Map(facet.options.map((o) => [o.id, o.parent]));
  }

  const isBelow = (facet, id, top) => {
    for (let p = facet.parents.get(id); p; p = facet.parents.get(p)) if (p === top) return true;
    return false;
  };

  function rulesFrom(chosen) {
    return facets.map((facet) => {
      const own = [...chosen].filter(([key]) => key.startsWith(`${facet.id}|`)).map(([key, state]) => [key.slice(facet.id.length + 1), state]);
      const only = own.filter(([, state]) => state === 'only').map(([id]) => id);
      return {
        any: facet.any,
        only: only.filter((id) => !only.some((other) => isBelow(facet, other, id))),
        not: own.filter(([, state]) => state === 'not').map(([id]) => id),
      };
    });
  }

  const onlyHit = (rule, ids) => !rule.only.length
    || (rule.any ? rule.only.some((id) => ids.includes(id)) : rule.only.every((id) => ids.includes(id)));
  const notHit = (rule, ids) => !rule.not.some((id) => ids.includes(id));
  const nameHit = (model, text) => !text || `${model.name} ${model.kit}`.toLowerCase().includes(text.toLowerCase());

  function countWith(chosen, text) {
    const rules = rulesFrom(chosen);
    return catalog.models.filter((m) => nameHit(m, text)
      && ownOf(m).every((ids, i) => onlyHit(rules[i], ids) && notHit(rules[i], ids))).length;
  }

  function recount() {
    const rules = rulesFrom(picks);
    counts = new Map();
    matched = new Set();
    const bump = (i, ids) => {
      for (const id of ids) {
        const key = `${facets[i].id}|${id}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    };
    for (const model of catalog.models) {
      if (!nameHit(model, nameText)) continue;
      const own = ownOf(model);
      const failing = [];
      for (let i = 0; i < rules.length && failing.length < 2; i++) {
        if (!onlyHit(rules[i], own[i]) || !notHit(rules[i], own[i])) failing.push(i);
      }
      if (!failing.length) {
        matched.add(model);
        own.forEach((ids, i) => bump(i, ids));
      } else if (failing.length === 1) {
        const [i] = failing;
        if (rules[i].any || onlyHit(rules[i], own[i])) bump(i, own[i]);
      }
    }
  }

  function setPick(key, state) {
    const { facet, option } = optionOf.get(key);
    if (state) picks.set(key, state);
    else picks.delete(key);
    if (state === 'only') return;
    for (const other of [...picks.keys()]) {
      const hit = optionOf.get(other);
      if (hit.facet === facet && isBelow(facet, hit.option.id, option.id)) picks.delete(other);
    }
  }

  const without = (key) => {
    const rest = new Map(picks);
    rest.delete(key);
    const { facet, option } = optionOf.get(key);
    for (const other of picks.keys()) {
      const hit = optionOf.get(other);
      if (hit.facet === facet && isBelow(facet, hit.option.id, option.id)) rest.delete(other);
    }
    return rest;
  };

  const activePicks = () => [...picks].filter(([key, state]) => {
    if (state !== 'only') return true;
    const { facet, option } = optionOf.get(key);
    return ![...picks].some(([other, s]) => s === 'only' && optionOf.get(other).facet === facet
      && isBelow(facet, optionOf.get(other).option.id, option.id));
  }).sort(([, a], [, b]) => Number(a === 'not') - Number(b === 'not'));

  const atDefault = () => !nameText && picks.size === DEFAULT_PICKS.length
    && DEFAULT_PICKS.every(([key, state]) => picks.get(key) === state);

  function clear() {
    picks.clear();
    for (const [key, state] of DEFAULT_PICKS) if (optionOf.has(key)) picks.set(key, state);
    nameText = '';
    query = '';
    changed();
  }

  function readUrl() {
    const params = new URLSearchParams(location.search);
    if (params.has('filter')) {
      picks.clear();
      for (const part of params.get('filter').split(',').filter(Boolean)) {
        const not = part.startsWith('!');
        const key = part.slice(Number(not)).replace(':', '|');
        if (optionOf.has(key)) picks.set(key, not ? 'not' : 'only');
      }
    }
    nameText = params.get('name') ?? '';
    const [groupKey, depth] = (params.get('group') ?? '').split('.');
    if (GROUPS[groupKey]) {
      group.key = groupKey;
      if (depth === 'auto') group.depth = 0;
      else if (depth) group.depth = Math.min(maxDepth, Math.max(1, Number(depth) || maxDepth));
    }
    const [sortKey, dir] = (params.get('sort') ?? '').split('.');
    if (SORTS[sortKey]) Object.assign(sort, { key: sortKey, dir: dir === 'desc' ? 'desc' : 'asc' });
  }

  function writeUrl() {
    const params = new URLSearchParams();
    if (!atDefault()) {
      params.set('filter', [...picks].map(([key, state]) => `${state === 'not' ? '!' : ''}${key.replace('|', ':')}`).join(','));
    }
    if (nameText) params.set('name', nameText);
    if (group.key !== 'kind') params.set('group', group.key);
    else if (group.depth !== maxDepth) params.set('group', `kind.${group.depth || 'auto'}`);
    if (sort.key !== 'name' || sort.dir !== 'asc') params.set('sort', `${sort.key}.${sort.dir}`);
    const text = params.toString();
    history.replaceState(null, '', `${location.pathname}${text ? `?${text}` : ''}${location.hash}`);
  }

  const panel = document.querySelector('#browse-panel');
  const strip = document.querySelector('#active-filters');
  const clearButton = document.querySelector('#clear-filters');
  const emptyHelp = document.querySelector('#empty-help');
  const openers = [...document.querySelectorAll('[data-view]')];

  function changed() {
    recount();
    writeUrl();
    onChange();
    renderBar();
    renderPanel();
  }

  const labelOf = (key) => {
    const { facet, option } = optionOf.get(key);
    return facet.id === 'version' || facet.id === 'lint' || facet.id === 'check' ? `${facet.title}: ${option.name}` : option.name;
  };

  function activeChip(key, state) {
    const { option } = optionOf.get(key);
    const label = labelOf(key);
    return button('active-chip', {
      'data-state': state,
      'aria-label': `Remove filter: ${state === 'not' ? 'not ' : ''}${label}`,
      onclick: () => { setPick(key); changed(); },
    }, option.hex ? h('i', { class: 'chip-dot', style: `background:${option.hex}` }) : null,
    `${state === 'not' ? 'not ' : ''}${label}`, h('span', { 'aria-hidden': 'true' }, '✕'));
  }

  function renderBar() {
    const active = activePicks();
    const total = active.length + (nameText ? 1 : 0);
    const value = {
      filter: total ? String(total) : '',
      group: group.key === 'kind' ? `Kind ${group.depth || 'auto'}` : GROUPS[group.key],
      sort: SORTS[sort.key].name,
    };
    for (const opener of openers) {
      opener.querySelector('b').textContent = value[opener.dataset.view];
      const arrow = opener.querySelector('i');
      if (arrow) arrow.textContent = sort.dir === 'asc' ? '↑' : '↓';
      opener.setAttribute('aria-expanded', String(view === opener.dataset.view));
    }
    strip.replaceChildren(
      ...(nameText ? [button('active-chip', {
        'data-state': 'only', 'aria-label': `Remove filter: name has ${nameText}`,
        onclick: () => { nameText = ''; changed(); },
      }, `“${nameText}”`, h('span', { 'aria-hidden': 'true' }, '✕'))] : []),
      ...active.map(([key, state]) => activeChip(key, state)),
    );
    clearButton.hidden = atDefault();
    emptyHelp.replaceChildren(...(matched.size ? [] : [
      ...(nameText ? [[`name has “${nameText}”`, countWith(picks, ''), () => { nameText = ''; }]] : []),
      ...active.map(([key, state]) => [
        `${state === 'not' ? 'not ' : ''}${labelOf(key)}`, countWith(without(key), nameText), () => setPick(key),
      ]),
    ].filter(([, count]) => count).map(([label, count, drop]) =>
      button('option', { onclick: () => { drop(); changed(); } }, `Drop ${label}`, h('small', {}, number.format(count))))));
  }

  function optionChip(facet, option) {
    const key = `${facet.id}|${option.id}`;
    const state = picks.get(key);
    const count = counts.get(key) ?? 0;
    const total = number.format(totals.get(key) ?? 0);
    return button(option.hex ? 'option option-colour' : 'option', {
      'data-key': key,
      'data-state': state,
      'data-none': count ? undefined : '',
      'aria-pressed': state === 'only' ? 'true' : 'false',
      'aria-label': `${option.name}, ${count} models${state === 'not' ? ', hidden' : ''}`,
      title: option.hint,
      onclick: () => { setPick(key, nextState(picks.get(key))); changed(); },
    }, option.hex ? h('i', { class: 'swatch', style: `background:${option.hex}` }) : null,
    option.icon ? h('span', { class: 'option-icon', html: option.icon }) : null,
    h('span', { class: 'option-name' }, option.name),
    h('small', { style: `min-width:${total.length}ch` }, number.format(count)));
  }

  function facetBlock(facet, titled) {
    const level = (parent, title) => {
      const own = facet.options.filter((o) => (o.parent ?? null) === parent);
      if (!own.length) return null;
      return h('div', {
        class: `options${facet.id === 'colour' ? ' options-colour' : ''}${parent ? ' options-under' : ''}`,
        role: 'group', 'aria-label': title,
      }, ...own.flatMap((o) => [
        optionChip(facet, o),
        picks.get(`${facet.id}|${o.id}`) === 'only' ? level(o.id, `In ${o.name}`) : null,
      ]).filter(Boolean));
    };
    const rows = [level(null, facet.title)].filter(Boolean);
    return titled && rows.length ? [h('h3', {}, facet.title), ...rows] : rows;
  }

  function searchResults() {
    const text = query.trim().toLowerCase();
    const named = catalog.models.filter((m) => nameHit(m, text)).length;
    const starts = (o) => Number(o.name.toLowerCase().split(/[\s-]/).some((word) => word.startsWith(text)));
    return [
      h('div', { class: 'options' }, button('option', {
        'data-none': named ? undefined : '',
        onclick: () => { nameText = query.trim(); query = ''; changed(); },
      }, `Model name has “${query.trim()}”`, h('small', {}, number.format(named)))),
      ...facets.flatMap((facet) => {
        const hits = facet.options.filter((o) => o.name.toLowerCase().includes(text))
          .sort((a, b) => starts(b) - starts(a)).slice(0, 24);
        return hits.length ? [h('h3', {}, facet.title), h('div', { class: 'options' }, ...hits.map((o) => optionChip(facet, o)))] : [];
      }),
    ];
  }

  function filterView() {
    const body = h('div', { class: 'panel-body' });
    const fill = () => {
      const own = facets.filter((f) => f.tab === tab);
      body.replaceChildren(...(query.trim() ? searchResults() : own.flatMap((f) => facetBlock(f, own.length > 1))));
      tabRow.hidden = Boolean(query.trim());
    };
    const tabRow = h('div', { class: 'panel-tabs', role: 'group', 'aria-label': 'Filter by' }, ...tabs.map((name) => {
      const used = activePicks().filter(([key]) => optionOf.get(key).facet.tab === name).length;
      return button('panel-tab', {
        'data-tab': name, 'aria-pressed': String(name === tab),
        onclick: () => { tab = name; renderPanel(true); },
      }, name, used ? h('b', {}, String(used)) : null);
    }));
    const search = h('input', {
      type: 'search', class: 'panel-search', id: 'filter-search', placeholder: 'Find a filter or model name',
      'aria-label': 'Find a filter or model name', autocomplete: 'off',
      oninput: (e) => { query = e.target.value; body.scrollTop = 0; fill(); },
    });
    search.value = query;
    fill();
    return [search, tabRow, body,
      h('p', { class: 'panel-hint' }, 'Tap once: only these · twice: hide these · again: off')];
  }

  function stepper(label, text, step, autoOn, setAuto, canLess, canMore) {
    return h('div', { class: 'step-row' }, h('span', {}, label), h('span', { class: 'stepper' },
      button('', { 'aria-label': `${label}: less`, 'data-key': `${label}-less`, disabled: canLess ? undefined : '', onclick: () => step(-1) }, '−'),
      h('output', {}, text),
      button('', { 'aria-label': `${label}: more`, 'data-key': `${label}-more`, disabled: canMore ? undefined : '', onclick: () => step(1) }, '+')),
    button('option', { 'data-key': `${label}-auto`, 'data-state': autoOn ? 'only' : undefined, 'aria-pressed': String(autoOn), onclick: setAuto }, 'Auto'));
  }

  function applyPerRow(n) {
    perRow = n;
    if (n) document.body.style.setProperty('--per-rij', n);
    else document.body.style.removeProperty('--per-rij');
    document.body.toggleAttribute('data-per-rij', Boolean(n));
  }

  function setPerRow(n) {
    applyPerRow(n);
    writeStore('catalogus-per-rij', { n: n || '' });
    onLayout();
    renderPanel();
  }

  function groupView() {
    const setDepth = (depth) => { group.depth = depth; changed(); };
    const columns = Number(document.querySelector('#paneel').style.getPropertyValue('--kolommen')) || 4;
    const shown = groupsShown();
    return [h('div', { class: 'panel-body' },
      h('div', { class: 'options', role: 'group', 'aria-label': 'Group by' }, ...Object.entries(GROUPS).map(([key, name]) =>
        button('option', {
          'data-key': key, 'data-state': group.key === key ? 'only' : undefined, 'aria-pressed': String(group.key === key),
          onclick: () => { group.key = key; changed(); },
        }, name))),
      group.key === 'kind' ? stepper('Kind level', group.depth ? `${group.depth} of ${maxDepth}` : 'auto',
        (by) => setDepth(Math.min(maxDepth, Math.max(1, (group.depth || 2) + by))), !group.depth, () => setDepth(group.depth ? 0 : maxDepth),
        group.depth !== 1, group.depth !== maxDepth) : null,
      stepper('Per row', String(perRow || columns),
        (by) => setPerRow(Math.min(PER_ROW.max, Math.max(PER_ROW.min, (perRow || columns) + by))), !perRow, () => setPerRow(perRow ? 0 : columns),
        (perRow || columns) > PER_ROW.min, (perRow || columns) < PER_ROW.max),
      shown.length > 1 ? h('h3', {}, 'Jump to') : null,
      shown.length > 1 ? h('div', { class: 'options' }, ...shown.map(({ title, count, element }) =>
        button('option', { onclick: () => element.scrollIntoView() }, title, h('small', {}, number.format(count))))) : null)];
  }

  const directionName = (key, dir) => SORTS[key][dir] ?? (dir === 'asc' ? 'Fewest first' : 'Most first');

  function sortView() {
    const pick = (key) => {
      if (sort.key === key) sort.dir = sort.dir === 'asc' ? 'desc' : 'asc';
      else Object.assign(sort, { key, dir: SORTS[key].first ?? 'desc' });
      changed();
    };
    const chips = (style) => h('div', { class: 'options', role: 'group', 'aria-label': 'Sort by' },
      ...Object.entries(SORTS).filter(([, s]) => Boolean(s.style) === style).map(([key, s]) => button('option', {
        'data-key': key, 'data-state': sort.key === key ? 'only' : undefined, 'aria-pressed': String(sort.key === key), onclick: () => pick(key),
      }, s.name, sort.key === key ? h('span', { 'aria-hidden': 'true' }, sort.dir === 'asc' ? '↑' : '↓') : null)));
    return [h('div', { class: 'panel-body' },
      h('div', { class: 'direction', role: 'group', 'aria-label': 'Direction' }, ...['asc', 'desc'].map((dir) => button('', {
        'data-key': dir, 'aria-pressed': String(sort.dir === dir), onclick: () => { sort.dir = dir; changed(); },
      }, `${dir === 'asc' ? '↑' : '↓'} ${directionName(sort.key, dir)}`))),
      chips(false),
      h('h3', {}, 'Style measurements'),
      chips(true),
      group.key === 'none' ? null : h('p', { class: 'panel-hint' }, 'Sorts inside each group. Group by None to sort all models.'))];
  }

  function renderPanel(fresh = false) {
    panel.hidden = !view;
    document.body.classList.toggle('panel-open', Boolean(view));
    if (!view) return;
    const top = fresh ? 0 : panel.querySelector('.panel-body')?.scrollTop ?? 0;
    const focused = panel.contains(document.activeElement) ? document.activeElement : null;
    const back = focused?.dataset.key ? `[data-key="${CSS.escape(focused.dataset.key)}"]`
      : focused?.dataset.tab ? `[data-tab="${focused.dataset.tab}"]` : null;
    const title = { filter: 'Filter', group: 'Group', sort: 'Sort' }[view];
    panel.setAttribute('aria-label', title);
    panel.replaceChildren(
      h('div', { class: 'panel-head' }, h('h2', {}, title),
        h('span', { class: 'panel-count' }, `${number.format(matched.size)} models`),
        button('panel-done', { onclick: () => open(null) }, 'Done')),
      ...{ filter: filterView, group: groupView, sort: sortView }[view](),
    );
    panel.querySelector('.panel-body').scrollTop = top;
    if (back) panel.querySelector(back)?.focus({ preventScroll: true });
  }

  function open(next) {
    const from = view;
    view = next === view ? null : next;
    query = '';
    renderPanel(true);
    renderBar();
    if (!view) openers.find((o) => o.dataset.view === from)?.focus({ preventScroll: true });
  }

  for (const opener of openers) opener.addEventListener('click', () => open(opener.dataset.view));
  clearButton.addEventListener('click', clear);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && view && !document.querySelector('dialog[open]')) open(null);
  });

  readUrl();
  for (const key of [...picks.keys()]) if (!optionOf.has(key)) picks.delete(key);
  applyPerRow(perRow);
  recount();

  return {
    group, sort,
    matches: (model) => matched.has(model),
    get count() { return matched.size; },
    pickedMaterials: () => [...picks].filter(([key, state]) => state === 'only' && key.startsWith('material|')).map(([key]) => key.slice(9)),
    refresh() {
      owns = new Map();
      recount();
      renderBar();
      renderPanel();
    },
    render() { renderBar(); renderPanel(); },
  };
}
