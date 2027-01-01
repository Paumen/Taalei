import { buildLimits, KIND_FIELDS, idUnder } from '../../lint/rules.mjs?v=37eda0b0fd';
import { stamped, withHash } from './stamps.js?v=04e3ee3113';
import { kindIcon } from './kind-icons.js?v=dd812f6e8f';

const load = (path) => fetch(stamped(path)).then((r) => (r.ok ? r.json() : null)).catch(() => null);

const [catalog, packs, curves, kinds, measures, vars, thumbs] = await Promise.all([
  load('../build/catalog.json'),
  load('../build/packs.json'),
  load('../build/size-curves.json'),
  load('../../lint/kinds.json'),
  load('../../lint/measures.json'),
  load('../../lint/variables.json'),
  load('../build/thumbs.json'),
]);

const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const DASH = '<span class="muted">—</span>';
const extra = (n, title) => (n ? ` <span class="extra" title="${esc(title)}">+${n}</span>` : '');
const breakdown = (counts, label = (k) => k) =>
  Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${label(k)} ×${n}`).join(' · ');

function majority(counts) {
  const entries = Object.entries(counts ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const total = entries.reduce((s, [, n]) => s + n, 0);
  if (!entries.length) return { key: null, rest: 0 };
  return { key: entries[0][0], rest: total - entries[0][1] };
}

function kitRows() {
  const slope = new Map((curves?.kits ?? []).map((k) => [k.kit, k]));
  const packsOf = (slug) => (packs ?? []).filter((p) => p.kit === slug);

  return catalog.kits.map((kit) => {
    const own = (kit.members?.map((m) => m.slug) ?? [kit.slug]).flatMap(packsOf);
    const origins = Object.keys(kit.origins ?? {}).filter((o) => o !== 'none');
    const sources = kit.packs?.length ? kit.packs : origins;
    const formats = [...new Set(own.flatMap((p) => p.format))];
    const inSource = own.length && own.every((p) => p.inSource != null)
      ? own.reduce((s, p) => s + p.inSource, 0) : null;

    const scale = majority(kit.scales);
    const scaleValue = scale.key === null || scale.key === 'none' ? null : Number(scale.key);

    const smoothTotal = Object.values(kit.smooth ?? {}).reduce((s, n) => s + n, 0);
    const flat = kit.smooth?.none ?? 0;
    const smoothed = smoothTotal - flat;
    const fit = slope.get(kit.slug);

    return {
      kit: kit.slug,
      url: kit.url,
      artist: kit.artist ?? null,
      source: sources.join(', ') || null,
      sources,
      license: kit.licenseLabel ?? null,
      scale: scaleValue,
      scaleRest: scale.rest,
      scaleTitle: breakdown(kit.scales ?? {}),
      count: kit.count ?? null,
      inSource,
      format: formats.join(', ') || null,
      smooth: smoothTotal ? (smoothed >= flat ? 'Yes' : 'No') : null,
      smoothRest: Math.min(smoothed, flat),
      smoothTitle: `${smoothed} smoothed · ${flat} not`,
      slope: fit?.slope ?? null,
      scatter: fit?.scatter ?? null,
      kitSize: kit.kitCheck?.factor ?? null,
      kitSizeLevel: kit.kitCheck?.level ?? null,
      kitSizeKinds: kit.kitCheck?.kinds ?? null,
    };
  });
}

const KIT_COLUMNS = [
  { key: 'kit', label: 'Kit', cell: (r) => (r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.kit)}</a>` : esc(r.kit)) },
  { key: 'scale', label: 'Scale', num: true, cell: (r) => (r.scale === null ? DASH : r.scale + extra(r.scaleRest, r.scaleTitle)) },
  { key: 'count', label: 'Cat/src', num: true, cell: (r) => `<span title="in catalog / in source">${r.count ?? '—'}/${r.inSource ?? '—'}</span>` },
  { key: 'smooth', label: 'Smooth', cell: (r) => (r.smooth === null ? DASH : r.smooth + extra(r.smoothRest, r.smoothTitle)) },
  { key: 'slope', label: 'Slope', num: true, cell: (r) => (r.slope === null ? DASH : r.slope.toFixed(2)) },
  { key: 'scatter', label: 'Scatter', num: true, cell: (r) => (r.scatter === null ? DASH : r.scatter.toFixed(2)) },
  { key: 'kitSize', label: 'Kit size', num: true, cell: (r) => (r.kitSize === null ? DASH
    : `<span title="median over ${r.kitSizeKinds} kinds">×${r.kitSize.toFixed(2)}</span>${r.kitSizeLevel ? ` <span class="extra">${r.kitSizeLevel}</span>` : ''}`) },
  { key: 'source', label: 'Source', cell: (r) => (r.source === null ? DASH
    : esc(r.sources[0]) + extra(r.sources.length - 1, r.sources.slice(1).join(', '))) },
  { key: 'license', label: 'License' },
  { key: 'format', label: 'Format' },
  { key: 'artist', label: 'Artist' },
];

function sortableTable(table, columns, rows, initial, { top = [], bottom = [] } = {}) {
  const name = columns[0].key;
  const startsAsc = (key) => !columns.find((c) => c.key === key).desc;
  let sortKey = initial;
  let asc = startsAsc(initial);

  const compare = (a, b) => {
    const x = a[sortKey];
    const y = b[sortKey];
    if (x === null && y === null) return a[name].localeCompare(b[name]);
    if (x === null) return 1;
    if (y === null) return -1;
    const d = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
    return (asc ? d : -d) || a[name].localeCompare(b[name]);
  };

  const draw = () => {
    const head = columns.map((c) => {
      const sort = c.key === sortKey ? ` aria-sort="${asc ? 'ascending' : 'descending'}"` : '';
      return `<th class="${c.num ? 'n' : ''}"${sort}><button type="button" data-k="${c.key}">${c.label}</button></th>`;
    }).join('');
    const body = [...top, ...rows.toSorted(compare), ...bottom].map((r) => `<tr>${columns.map((c) => {
      const v = c.cell ? c.cell(r) : (r[c.key] === null ? DASH : esc(r[c.key]));
      return `<td class="${[c.num && 'n', c.wrap && 'wrapt'].filter(Boolean).join(' ')}">${v}</td>`;
    }).join('')}</tr>`).join('');
    table.innerHTML = `<thead><tr>${head}</tr></thead><tbody>${body}</tbody>`;
  };

  table.addEventListener('click', (e) => {
    const key = e.target.closest('th button')?.dataset.k;
    if (!key) return;
    asc = key === sortKey ? !asc : startsAsc(key);
    sortKey = key;
    draw();
  });
  draw();
  return draw;
}

const kindTerms = (expr) => (expr ?? '').split(/[|&]/).map((t) => t.trim().replace(/^!/, ''))
  .filter((t) => t.startsWith('kind:')).map((t) => t.slice(5));

const rowText = (row) => `${row.id} ${row.field} ${row.assert} ${Array.isArray(row.value) ? row.value.join('–') : row.value}`;

function exemptionsByKind() {
  const scopes = new Map();
  const rows = new Map();
  const add = (map, kind, text) => map.set(kind, [...(map.get(kind) ?? []), text]);
  const walk = (node, path) => {
    for (const [key, value] of Object.entries(node ?? {})) {
      if (key === 'exemptKinds' && Array.isArray(value)) {
        for (const kind of value) add(scopes, kind, path || 'limits');
      } else if (value && typeof value === 'object' && !Array.isArray(value)) walk(value, path ? `${path}.${key}` : key);
    }
  };
  walk(vars, '');
  for (const row of measures?.rows ?? []) {
    for (const kind of kindTerms(row.except)) add(rows, kind, row.id);
  }
  const out = new Map();
  for (const kind of new Set([...scopes.keys(), ...rows.keys()])) {
    out.set(kind, [
      scopes.has(kind) && `exempt from ${scopes.get(kind).join(', ')}`,
      rows.has(kind) && `exempt from ${rows.get(kind).join(', ')}`,
    ].filter(Boolean));
  }
  return out;
}

function rulesByKind() {
  const out = new Map();
  for (const row of measures?.rows ?? []) {
    for (const kind of kindTerms(row.when)) out.set(kind, [...(out.get(kind) ?? []), rowText(row)]);
  }
  return out;
}

const OWN_SKIP = new Set(['id', 'children', 'high.min', 'high.max', 'longest.min', 'longest.max', 'tpu.max', 'bands.max', 'thin.min']);
const scaleRule = (value) => {
  if (typeof value === 'number') return `×${value}`;
  const fields = Object.entries(value);
  if (!fields.length) return 'no limits yet';
  const measures = [...new Set(fields.map(([f]) => f.split('.')[0]))];
  return measures.map((m) => `${m} ${value[`${m}.min`] ?? '…'}–${value[`${m}.max`] ?? '…'}`).join(', ');
};

const ownRules = (node) => Object.entries(node).filter(([k]) => !OWN_SKIP.has(k)).map(([k, v]) => {
  if (k === 'has') return `has ${v.map((alt) => (Array.isArray(alt) ? alt.join(' | ') : alt)).join(' & ')}`;
  if (k === 'scale') return `scale ${Object.entries(v).map(([name, rule]) => `${name} ${scaleRule(rule)}`).join(', ')}`;
  if (k === 'defaults') return `defaults ${Object.entries(v).map(([field, value]) => `${field} ${value}`).join(', ')}`;
  return `${k} ${Array.isArray(v) ? v.join(', ') : v}`;
});

const LARGE = 40;
const kindTags = new Map(catalog.tags.filter((t) => t.type === 'kind').map((t) => [t.id, t]));
const modelId = (m) => `${m.kit}/${m.name}`;
const longest = (m) => Math.max(...m.wdh);

function kindIndex() {
  const limits = buildLimits(kinds);
  const looks = buildLimits(kinds, KIND_FIELDS);
  const curveOf = new Map((curves?.kinds ?? []).map((k) => [k.kind, k]));
  const rules = rulesByKind();
  const exempt = exemptionsByKind();
  const ownModels = Map.groupBy(catalog.models, (m) => m.kind);
  const index = new Map();

  const walk = (node, depth, parent) => {
    const tag = kindTags.get(node.id);
    const kind = {
      id: node.id,
      name: tag?.name ?? node.id.split('-').at(-1),
      description: tag?.description ?? '',
      depth,
      parent,
      own: (ownModels.get(node.id) ?? []).toSorted((a, b) => longest(a) - longest(b)),
      limits: { ...limits.get(node.id), ...looks.get(node.id) },
      curve: curveOf.get(node.id),
      rules: [...ownRules(node), ...(rules.get(node.id) ?? [])],
      exempt: exempt.get(node.id) ?? [],
    };
    index.set(node.id, kind);
    kind.children = (node.children ?? []).map((child) => walk(child, depth + 1, kind));
    kind.models = [...kind.own, ...kind.children.flatMap((c) => c.models)];
    kind.kits = new Set(kind.models.map((m) => m.collection ?? m.kit)).size;
    return kind;
  };
  for (const root of kinds.kinds) walk(root, 0, null);
  return index;
}

const branch = (kind) => kind.children.flatMap((c) => [c, ...branch(c)]);
const lineage = (kind) => (kind ? [...lineage(kind.parent), kind] : []);

function samples(kind, n) {
  const pictured = kind.own.filter((m) => thumbs?.models[modelId(m)]);
  if (!kind.children.length) {
    const count = Math.min(n, pictured.length);
    return Array.from({ length: count }, (_, i) => pictured[Math.floor(((i + 0.5) * pictured.length) / count)]);
  }
  const pools = kind.children.toSorted((a, b) => b.models.length - a.models.length).map((c) => samples(c, n));
  const out = [];
  for (let i = 0; i < n; i++) for (const pool of pools) if (pool[i]) out.push(pool[i]);
  return out.slice(0, n);
}

function picture(model) {
  const spot = model && thumbs?.models[modelId(model)];
  const sheet = spot && thumbs.sheets[spot.kind];
  if (!sheet) return '<span class="pic"></span>';
  const { cols } = sheet;
  return `<span class="pic" title="${esc(modelId(model))}"><img class="sprite" loading="lazy" decoding="async" alt="" src="${withHash(`../build/thumbs/${spot.kind}.webp`, sheet.v)}"`
    + ` style="--cols:${cols};--col:${spot.at % cols};--row:${Math.floor(spot.at / cols)}"></span>`;
}

const kindHref = (id) => `#kinds${id ? `/${id}` : ''}`;
const number = (n) => n.toLocaleString('en');

const SCALE_MIN = Math.log(kinds.defaults['longest.min']);
const SCALE_SPAN = Math.log(kinds.defaults['longest.max']) - SCALE_MIN;
const scalePos = (v) => Math.min(100, Math.max(0, ((Math.log(v) - SCALE_MIN) / SCALE_SPAN) * 100));
const SCALE_TICKS = [0.1, 1, 10];

const measureOf = (kind) => ['longest', 'high'].find((m) => ['min', 'max'].some((e) => (kind.limits[`${m}.${e}`]?.from ?? 'defaults') !== 'defaults'));

function sizeCell(kind) {
  const measure = measureOf(kind);
  const ticks = SCALE_TICKS.map((t) => `<i style="left:${scalePos(t)}%"></i>`).join('');
  if (!measure) return `<span class="track">${ticks}</span><span class="range muted">—</span>`;
  const lo = kind.limits[`${measure}.min`];
  const hi = kind.limits[`${measure}.max`];
  const from = scalePos(lo?.value ?? 0.05);
  const inherited = [lo, hi].every((l) => !l || l.from !== kind.id);
  const title = `${measure} ${lo?.value ?? '…'}–${hi?.value ?? '…'} m${inherited ? `, from ${(lo ?? hi).from}` : ''}`;
  return `<span class="track${inherited ? ' inherited' : ''}" title="${esc(title)}">${ticks}<b style="left:${from}%;width:${scalePos(hi?.value ?? 30) - from}%"></b></span>`
    + `<span class="range${inherited ? ' muted' : ''}" title="${esc(title)}">${measure === 'high' ? '↕ ' : ''}${lo?.value ?? ''}–${hi?.value ?? ''}</span>`;
}

function kindRow(kind, indent, path = '') {
  const tpu = kind.limits['tpu.max'];
  const notes = [...kind.rules, ...kind.exempt];
  return `<a class="row" href="${kindHref(kind.id)}" style="--indent:${indent}">`
    + `<span class="who">${picture(kind.children.length ? kind.models[Math.floor(kind.models.length * 0.3)] : samples(kind, 1)[0])}<span class="name">${esc(kind.name)}${path ? `<small>${esc(path)}</small>` : ''}</span></span>`
    + `<span class="n">${number(kind.models.length)}</span>`
    + sizeCell(kind)
    + `<span class="n${tpu?.from === kind.id ? '' : ' muted'}">${tpu ? `${tpu.value / 1000}k` : '—'}</span>`
    + `<span class="n muted" title="${esc(notes.join('\n'))}">${notes.length || ''}</span></a>`;
}

const rowTable = (rows) => `<div class="rows"><div class="row head"><span>Kind</span><span class="n">Models</span>`
  + `<span class="axis">${SCALE_TICKS.map((t) => `<i style="left:${scalePos(t)}%">${t}</i>`).join('')}</span><span class="range">Size m</span>`
  + `<span class="n">TPU</span><span class="n">Rules</span></div>${rows.join('')}</div>`
  + '<p><small>Size is the longest side, or the height with ↕. Faded: inherited from a kind above. TPU: most triangles per unit.</small></p>';

function topCard(kind) {
  const count = kind.children.length;
  const cols = count > 5 ? Math.ceil(count / 2) : count;
  const perTile = Math.floor(10 / cols);
  const tiles = kind.children.map((child) => `<a class="tile" href="${kindHref(child.id)}">`
    + `<span class="pics">${samples(child, perTile).map(picture).join('')}</span>`
    + `<span class="label">${esc(child.name)} <small>${number(child.models.length)}</small></span></a>`).join('');
  return `<section class="card"><a class="top" href="${kindHref(kind.id)}">${kindIcon(kind.id)}<b>${esc(kind.name)}</b>`
    + `<small>${branch(kind).length + 1} kinds</small><span class="n">${number(kind.models.length)}</span></a><div class="tiles" style="--cols:${cols}">${tiles}</div></section>`;
}

function limitFact(kind, label, lo, hi, unit = '') {
  const parts = [kind.limits[lo], kind.limits[hi]];
  const set = parts.filter(Boolean);
  if (!set.length) return '';
  const value = parts.every(Boolean) ? `${parts[0].value}–${parts[1].value}` : `${parts[0] ? '≥' : '≤'} ${set[0].value}`;
  const from = [...new Set(set.map((l) => l.from))].filter((id) => id !== kind.id)
    .map((id) => (id === 'defaults' ? 'default' : `from ${kindIndexed.get(id)?.name ?? id}`)).join(', ');
  return fact(label, `${value}${unit}`, from);
}

const fact = (label, value, note = '') => `<div class="${note ? 'inherited' : ''}"><dt>${label}</dt><dd>${esc(value)}${note ? ` <small>${esc(note)}</small>` : ''}</dd></div>`;

function curveText(c) {
  if (!c) return '—';
  if (!c.curve) return `no, ${c.reason}`;
  if (c.storeys) return 'by storeys';
  const scale = Object.entries(c.scale ?? {}).map(([k, v]) => `${k} ${v} m`);
  return `real ${[c.real === undefined ? '' : `${c.real} m`, ...scale].filter(Boolean).join(', ')}${c.high ? ' high' : ''}`;
}

function kindPage(kind) {
  const crumbs = [`<a href="${kindHref()}">All kinds</a>`,
    ...lineage(kind.parent).map((k) => `<a href="${kindHref(k.id)}">${esc(k.name)}</a>`)].join(' › ');
  const chips = (label, list, cls = '') => (list.length
    ? `<p class="chips"><small>${label}</small> ${list.map((t) => `<span class="chip ${cls}">${esc(t)}</span>`).join('')}</p>` : '');
  const below = branch(kind);
  const measure = measureOf(kind);
  const shown = below.length && kind.own.length > LARGE ? kind.own.slice(0, LARGE) : kind.own;
  return `<nav class="crumbs" aria-label="Path">${crumbs}</nav>`
    + `<h2>${kindIcon(kind.depth ? '' : kind.id)}${esc(kind.name)} <small>${number(kind.models.length)} models · ${kind.kits} kits</small></h2>`
    + `<p class="about">${kind.description ? esc(kind.description) : '<span class="muted">No description yet.</span>'}</p>`
    + `<dl class="facts">${measure === 'high' ? '' : limitFact(kind, 'Longest side', 'longest.min', 'longest.max', ' m')}${measure === 'longest' ? '' : limitFact(kind, 'Height', 'high.min', 'high.max', ' m')}`
    + `${limitFact(kind, 'TPU', 'tpu.min', 'tpu.max')}${limitFact(kind, 'Bands', 'bands.min', 'bands.max')}${limitFact(kind, 'Thinnest', 'thin.min', 'thin.max', ' m')}`
    + `${fact('Size curve', curveText(kind.curve))}</dl>`
    + chips('Rules', kind.rules) + chips('Exceptions', kind.exempt, 'dashed')
    + (below.length ? rowTable(below.map((k) => kindRow(k, k.depth - kind.depth - 1))) : '')
    + (kind.own.length ? `${below.length ? `<h3>In ${esc(kind.name)} itself <small>${kind.own.length}</small></h3>` : ''}<div class="gallery">${shown.map(picture).join('')}</div>` : '');
}

const kindIndexed = kindIndex();
const kindList = [...kindIndexed.values()];
const kindView = document.getElementById('kind-view');
const search = document.getElementById('kind-search');
let overviewScroll = 0;
let shownKind = null;

function drawOverview() {
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) {
    kindView.innerHTML = `<div class="cards">${kindList.filter((k) => !k.depth).map(topCard).join('')}</div>`;
    return;
  }
  const hits = (text) => words.every((w) => text.toLowerCase().includes(w));
  const byName = kindList.filter((k) => hits(`${k.name} ${k.id}`));
  const byText = kindList.filter((k) => !byName.includes(k) && hits(`${k.id} ${k.description}`));
  const rows = [...byName, ...byText].map((k) => kindRow(k, 0, lineage(k.parent).map((p) => p.name).join(' › ')));
  kindView.innerHTML = rows.length ? rowTable(rows) : '<p class="muted">No kind matches.</p>';
}

function showKind(id) {
  const kind = kindIndexed.get(id) ?? null;
  if (!shownKind && kind) overviewScroll = scrollY;
  shownKind = kind;
  search.hidden = Boolean(kind);
  if (kind) kindView.innerHTML = kindPage(kind);
  else drawOverview();
  scrollTo(0, kind ? 0 : overviewScroll);
}
search.addEventListener('input', drawOverview);

const roots = kindList.filter((k) => !k.depth);
let asShare = false;

function artistRows() {
  const names = new Map(catalog.tags.filter((t) => t.type === 'artist').map((t) => [t.id, t.name]));
  const row = (id, models) => ({
    id,
    artist: names.get(id) ?? 'All',
    total: models.length,
    ...Object.fromEntries(roots.map((k) => [k.id, models.filter((m) => idUnder(m.kind, k.id)).length])),
  });
  const groups = Map.groupBy(catalog.models, (m) => m.tags.find((t) => names.has(t)));
  const all = [...groups].map(([id, models]) => row(id, models));
  return {
    known: all.filter((r) => r.id !== 'artist-unknown'),
    ends: { top: [row('all', catalog.models)], bottom: all.filter((r) => r.id === 'artist-unknown') },
  };
}

function shareText(n, total) {
  const share = (n / total) * 100;
  return share < 1 ? '<1' : String(Math.round(share));
}

const shortCount = (n) => (n < 1000 ? n : `${(n / 1000).toFixed(1)}k`);

function kindCell(row, kind) {
  const n = row[kind.id];
  if (!n) return '<span class="muted">·</span>';
  const title = `${row.artist}, ${kind.name}: ${number(n)} of ${number(row.total)} models (${shareText(n, row.total)}%)`;
  return `<span class="heat" style="--heat:${Math.round(Math.sqrt(n / row.total) * 60)}%" title="${esc(title)}">${asShare ? esc(shareText(n, row.total)) : shortCount(n)}</span>`;
}

const artists = artistRows();
const ARTIST_COLUMNS = [
  { key: 'artist', label: 'Artist' },
  { key: 'total', label: '<span class="up">Models</span>', num: true, desc: true, cell: (r) => number(r.total) },
  ...roots.map((k) => ({ key: k.id, label: `<span class="up">${esc(k.name)}</span>${kindIcon(k.id)}`, num: true, desc: true, cell: (r) => kindCell(r, k) })),
];
const drawArtists = sortableTable(document.getElementById('artists'), ARTIST_COLUMNS, artists.known, 'total', artists.ends);
const units = document.querySelectorAll('#artist-unit button');
for (const button of units) {
  button.addEventListener('click', () => {
    asShare = button.dataset.unit === 'share';
    for (const b of units) b.setAttribute('aria-pressed', String(b === button));
    drawArtists();
  });
}

const kitList = kitRows();
sortableTable(document.getElementById('kits'), KIT_COLUMNS, kitList, 'kit');

const counts = {
  kits: `${kitList.length} kits · ${catalog.models.length} models`,
  artists: `${artists.known.length} artists · ${number(catalog.models.length)} models`,
  kinds: `${kindList.length} kinds · ${number(catalog.models.length)} models`,
};
const TABS = ['kits', 'artists', 'kinds'];
function route() {
  const [tab, id] = location.hash.slice(1).split('/');
  const name = TABS.includes(tab) ? tab : 'kits';
  for (const t of TABS) {
    document.getElementById(`tab-${t}`).setAttribute('aria-selected', String(t === name));
    document.getElementById(`panel-${t}`).hidden = t !== name;
  }
  document.getElementById('telling').textContent = counts[name];
  if (name === 'kinds') showKind(id);
}
for (const t of TABS) document.getElementById(`tab-${t}`).addEventListener('click', () => { location.hash = t; });
addEventListener('hashchange', route);
route();
