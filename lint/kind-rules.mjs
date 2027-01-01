import {
  buildChecks, checkModel, idUnder, isBuilding, isExempt, limitsForModel, matchTerm, matUnder,
  paletteOf, resolveValue, withKindFields, SCALE_PREFIX,
} from './rules.mjs';
import { read, VARS } from './report.mjs';

const HELP = `kind-rules.mjs <kind | kit/model> [tag ...] [size:xs|s|m|l|xl]

Prints every rule the lint JSON holds for one kind, resolved the way the lints
read them: size, tri budget, materials, bands, palettes, the by-eye rules of the
kind (eye) and the rows of lint/measures.json. Read it before making or changing
a model.
kind       an id of lint/kinds.json, or part of one.
kit/model  a catalogue model: its kind, tags and size are used, and its
           current findings are listed.
tag ...    the tags a planned model will carry (materials, plural, hero,
           scale-small, ...), taken as its whole tag list. Without them a
           condition on tags stays open and is printed after the row as
           "when" or "unless".
By-eye rules for every kind are not here: docs/style_brief.md, docs/asset_style_guide.md.`;

const args = process.argv.slice(2);
if (!args.length || args.includes('--help')) {
  console.log(HELP);
  process.exit(args.length ? 0 : 1);
}

const KINDS = read(VARS.kinds);
const MATERIALS = read(VARS.materials);
const { models } = read(VARS.models);
const checks = buildChecks({ vars: VARS, kinds: KINDS, materials: MATERIALS, measures: read(VARS.measures) });
const { materialIds } = checks;

const nodes = new Map();
const walk = (node, parent) => {
  nodes.set(node.id, { node, parent });
  for (const child of node.children ?? []) walk(child, node.id);
};
for (const root of KINDS.kinds) walk(root, null);

const stop = (text) => { console.log(text); process.exit(1); };

function kindOf(word) {
  if (nodes.has(word)) return word;
  const near = [...nodes.keys()].filter((id) => id.includes(word.toLowerCase()));
  if (near.length === 1) return near[0];
  return stop(near.length ? `${word} fits several kinds:\n  ${near.join('\n  ')}` : `no kind: ${word}`);
}

const [word, ...rest] = args;
const real = word.includes('/') ? models.find((m) => `${m.kit}/${m.name}` === word) : null;
if (word.includes('/') && !real) stop(`not in the catalogue: ${word}`);
const sizeArg = rest.find((a) => a.startsWith('size:'))?.slice(5);
const tagArgs = rest.filter((a) => !a.startsWith('size:'));
const kind = real ? real.kind : kindOf(word);
const subject = withKindFields(real ?? { kind, tags: tagArgs, size: sizeArg }, checks.kindFields);
const tags = subject.tags ?? [];

const known = (key) => {
  if (real || key === 'kind' || key === 'thinneed') return true;
  if (['mat', 'tag', 'attr', 'nmat'].includes(key)) return tags.length > 0;
  return subject[key] !== undefined;
};

function restOf(term) {
  const branches = [];
  for (const branch of term.split('|')) {
    const open = [];
    let dead = false;
    for (const raw of branch.split('&')) {
      const text = raw.trim();
      const key = text.replace(/^!/, '').match(/^[a-zA-Z]+/)?.[0];
      if (text !== '*' && !known(key)) open.push(text);
      else if (!matchTerm(text, subject, materialIds, VARS)) dead = true;
    }
    if (dead) continue;
    if (!open.length) return true;
    branches.push(open.join(' & '));
  }
  return branches.length ? branches.join(' | ') : false;
}

const out = [];
const block = (title, lines) => {
  lines.forEach((line, i) => out.push(`${(i ? '' : title).padEnd(10)}${line}`));
};

const chain = [];
for (let at = kind; at; at = nodes.get(at).parent) chain.unshift(at);
const { node } = nodes.get(kind);
out.push(real ? `${word}  (${kind})` : kind);
if (chain.length > 1) block('under', [chain.slice(0, -1).join(' > ')]);
if (node.children?.length) block('children', [node.children.map((c) => c.id).join(', ')]);
if (real) block('model', [`size ${real.size}, w×d×h ${real.wdh.join(' × ')}, ${real.tris} tris, tpu ${real.tpu}, ${real.bands} bands`, `tags ${tags.join(' ') || '—'}`]);
else if (tags.length || sizeArg) block('planned', [[...tags, sizeArg && `size:${sizeArg}`].filter(Boolean).join(' ')]);

const median = (values) => {
  const s = [...values].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const round = (v) => Math.round(v * 1000) / 1000;

const kindLimits = checks.limits.get(kind);
const measureLines = (limits) => ['high', 'longest'].flatMap((m) => {
  const lo = limits[`${m}.min`];
  const hi = limits[`${m}.max`];
  if (!lo || !hi) return [lo ?? hi].filter(Boolean).map((one) => `${m} ${lo ? 'min' : 'max'} ${one.value}  (${one.from})`);
  const from = lo.from === hi.from ? lo.from : `min: ${lo.from}, max: ${hi.from}`;
  return [`${m} ${lo.value} – ${hi.value}  (${from})`];
});
const own = ['high', 'longest'].find((m) => [`${m}.min`, `${m}.max`].some((f) => kindLimits[f] && kindLimits[f].from !== 'defaults')) ?? 'longest';

const size = [];
const sized = limitsForModel(subject, kindLimits, checks.scales);
const exemptTag = tags.find((t) => VARS.exemptTags.includes(t));
if (isExempt(subject, VARS)) size.push('not checked: the kind is exempt');
else if (sized.refused) size.push(`error: ${sized.refused} not on ${kind} (${sized.why})`);
else if (isBuilding(kind)) size.push('a building is held to its storeys only (T07)');
else if (exemptTag) size.push(`not checked: tagged ${exemptTag}`);
else {
  size.push(...measureLines(sized.limits));
  const scale = checks.scales.get(kind);
  if (scale && !sized.scale) {
    for (const key of Object.keys(scale.config)) {
      const tag = `${SCALE_PREFIX}${key}`;
      size.push(...measureLines(limitsForModel({ kind, tags: [tag] }, kindLimits, checks.scales).limits).map((l) => `${tag}: ${l}`));
    }
  }
  size.push(`past a limit by up to ${VARS.warnBand * 100}% is a warning, further an error; not checked with ${VARS.exemptTags.join(', ')}`);
}
block('size', size);

const surface = checks.kindFields.get(kind).surface;
if (surface?.value) block('surface', [`seat or top at ${surface.value} ± ${VARS.surface.tolerance}  (G33, ${surface.from}); not checked with ${VARS.surface.exemptTags.join(', ')}`]);

const tpu = kindLimits['tpu.max'];
const tpuFactor = tags.reduce((p, t) => p * (VARS.tpu.tagFactors[t] ?? 1), 1);
const factors = Object.entries(VARS.tpu.tagFactors).map(([t, f]) => `${t} ×${f}`).join(', ');
const trisMax = tags.reduce((p, t) => p * (VARS.tris.tagFactors[t] ?? 1), VARS.tris.max);
const total = VARS.tris.exemptKinds.some((k) => idUnder(kind, k)) ? 'total not checked: the kind is exempt' : `total max ${trisMax} per model  ${Object.entries(VARS.tris.tagFactors).map(([t, f]) => `${t} ×${f}`).join(', ')}`;
if (isExempt(subject, VARS)) block('tris', [total, 'tpu not checked: the kind is exempt']);
else if (tpu) block('tris', [total, `tpu max ${tpu.value * tpuFactor}  (${tpu.from})  ${factors}; not checked with ${VARS.tpu.exemptTags.join(', ')}`]);

const peers = models.filter((m) => idUnder(m.kind, kind));
const plain = peers.filter((m) => !(m.tags ?? []).some((t) => VARS.exemptTags.includes(t) || t.startsWith(SCALE_PREFIX)));
const valueOf = (m) => (own === 'high' ? m.wdh[2] : Math.max(...m.wdh));
const peerLines = [`${peers.length} models in ${new Set(peers.map((m) => m.kit)).size} kits`];
if (plain.length) {
  const values = plain.map(valueOf);
  peerLines.push(`${own} median ${round(median(values))}, from ${Math.min(...values)} to ${Math.max(...values)}  (${plain.length} without scale or exempt tags)`);
}
block('peers', peerLines);

const matRules = checks.mat.get(kind);
const mats = [];
for (const [family, { required, from }] of matRules.subtype) mats.push(`a model carrying ${family} carries ${[required].flat().join(' or ')}  (${from})`);
for (const { any, from } of matRules.has) mats.push(`needs ${any.join(' or ')}  (${from})`);
if (VARS.mat.exemptKinds.some((k) => idUnder(kind, k))) block('materials', ['not checked: the kind is exempt']);
else if (mats.length) block('materials', mats);

block('glass', [checks.kindFields.get(kind).seethrough?.value
  ? `may be see-through: ${VARS.glass.tag}  (G36)`
  : `never see-through: no ${VARS.glass.tag}  (G36)`]);

const bandLines = [];
for (const [mat, { bands, from }] of checks.bands.get(kind)) {
  const groups = (Array.isArray(bands[0]) ? bands : [bands]).map((g) => g.join(' or ')).join(', and ');
  bandLines.push(`${mat ? `a model carrying ${mat}` : 'every model'} shows ${groups}  (${from})`);
}
if (bandLines.length) block('bands', bandLines);

const carried = new Map();
for (const m of peers) for (const t of m.tags ?? []) if (materialIds.has(t)) carried.set(t, (carried.get(t) ?? 0) + 1);
const isMat = (t) => materialIds.has(t);
const named = [...matRules.subtype.values()].flatMap((r) => [r.required].flat()).concat(matRules.has.flatMap((h) => h.any));
const allowed = (id) => [...matRules.subtype].every(([family, { required }]) =>
  !matUnder(materialIds, id, family) || [required].flat().some((r) => matUnder(materialIds, id, r)));
const wanted = tags.some(isMat)
  ? tags.filter(isMat)
  : [...new Set([
    ...[...materialIds.keys()].filter((id) => named.some((n) => matUnder(materialIds, id, n)) && allowed(id)),
    ...[...carried].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([id]) => id),
  ])];
const paletteLines = wanted.flatMap((id) => {
  const palette = paletteOf(id, subject.size, kind, checks.palettes);
  if (!palette) return [];
  return [`${id.padEnd(22)}${`${carried.get(id) ?? 0} peers`.padEnd(11)}${palette.bands.join(' ')}`];
});
if (paletteLines.length) block('palettes', [...paletteLines, 'a model shows at least one band of each material it carries']);

const eye = [...chain].reverse().flatMap((id) => (nodes.get(id).node.eye ?? []).map((text) => `${text}  (${id})`));
if (eye.length) block('by eye', eye);

const thickRef = median(peers.filter((m) => m.kind === kind && m.thickRel > 0).map((m) => m.thick / m.thickRel));
const rows = [];
for (const row of checks.measures) {
  const when = restOf(row.when);
  const except = row.except ? restOf(row.except) : false;
  if (when === false || except === true) continue;
  const field = typeof row.value === 'string' && row.value.match(/^[a-zA-Z]+/)?.[0];
  const value = field && !known(field) ? row.value : [resolveValue(row.value, subject, materialIds, VARS)].flat().join('–');
  const note = row.field === 'thickRel' && thickRef ? `  (peers' median thick about ${round(thickRef)})` : '';
  rows.push([
    `${row.id}  ${row.field} ${row.assert} ${value}  ${row.level ?? 'error'}${note}`,
    when === true ? '' : `when ${when}`,
    except === false ? '' : `unless ${except}`,
  ].filter(Boolean).join('  ·  '));
}
block('measures', rows);

const { golden, sides, backface } = VARS;
block('all', [
  `${golden.except.R01.includes(kind) ? 'no smallest size (exempt from R01)' : `longest side at least ${golden.minLongest} (R01)`}; round loops at most ${sides.max} sides (G01, not ${sides.exemptTags.join(', ')})`,
  `back faces (G28): above ${backface.above.warn * 100}% warning, ${backface.above.error * 100}% error; below ${backface.below.warn * 100}% warning, ${backface.below.error * 100}% error`,
  'golden rules R01–R12: node lint/golden.mjs; by-eye rules for every kind: docs/style_brief.md, docs/asset_style_guide.md',
]);

if (real) {
  const { lint = [] } = checkModel(real, checks);
  block('findings', lint.length ? lint.map((f) => `${f.level.padEnd(8)}${f.check.padEnd(10)}${f.text}`) : ['none']);
}

console.log(out.join('\n'));
