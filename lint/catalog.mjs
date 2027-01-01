import { execFileSync } from 'node:child_process';
import { buildChecks, modelFindings } from './rules.mjs';
import { modelsOf, read, report, VARS, wordsOrHelp } from './report.mjs';

const CHECKS = ['size', 'tpu', 'mat', 'palette', 'bands', 'measures', 'backface'];

const HELP = `catalog.mjs [check ...] [row id ...] [kit/model ...]

Checks the models of catalog/build/catalog.json against the limits of their
kind. Without words every check runs on every model. A row id, such as G27,
runs that row of lint/measures.json. kind-rules.mjs prints the limits of one
kind. A limit set on a kind holds for everything under it; the deepest one is
read. Settings and exemptions are in lint/variables.json.

size      high and longest of the kind in lint/kinds.json. The nearest kind
          that sets either decides which one counts; the other comes from
          defaults. A kind's own defaults replace the general ones below it.
          scale-small and scale-big take the scale of the kind: a number
          multiplies its limits, an object sets them. Past a limit by no more
          than warnBand is a warning, further an error.
          For a kit, or a collection, with models in at least kit.minKinds
          kinds that set their own min and max: the median over those kinds of
          how far its models sit from the middle of their range. Past kit.warn
          a warning, past kit.error an error.
tpu       tris per unit of footprint x height, each floored so a small model is
          not read as dense, against tpu.max of the kind, and the total tris
          against tris.max. tagFactors multiply both per tag (hero 2).
mat       mat.<material> on a kind: a model that carries the material carries
          this subtype, or one of the list. has: a plain entry is required, a
          nested list is any one of them; every has down the chain holds. Also
          a model carrying a material together with a subtype of it.
palette   the model shows at least one band of each material it carries: bands
          in lint/materials.json, bands.<size> for that size, and
          palette.<material> on a kind, which adds bands. A list with
          transparent is not checked.
bands     band on a kind: the model shows one band of the list. band.<material>
          holds for a model carrying that material. In a list of lists every
          inner list holds.
measures  the rows of lint/measures.json, in catalogue units:
  minTube   width of the thinnest tube or stick. A tube is a part whose every
            slice is a ring of at least five directions, at least 2.5 diameters
            long; width is twice the median slice radius. A stick is at least 6
            times as long as its wide side; width is its narrow side. A piece
            under 0.026 lying within 0.002 of another face does not count.
  minWall   thinnest wall: rays from sampled faces into the part to the first
            face facing back within 25 degrees; per part the 20% mark by area,
            the lowest part counts. Parts under 0.2% of the surface, and depths
            under 0.026 lying within 0.002 of another part, do not count.
  thick     twice the mean depth of the solid over the middle extent; gaps
            under about 7% of the longest extent closed. thickRel divides by
            the median of the kind; none under 8 models, plural, piece, comp
            and set left out.
  leaf      1 when the kind has no children in lint/kinds.json.
backface  G28: the largest share of the silhouette that shows back faces, over
          16 views above the horizon and one from below, from
          catalog/build/backfaces.json (made by node catalog/tools/backfaces.mjs).
          Causes: doubled (two opposite copies of one face), inverted (wound
          against its normals or neighbours), inside-out (a closed shell wound
          inward), open (a single-sided surface), other. A view of a changed
          model whose share grew by more than backface.worse since
          backface.base is an error.`;

const words = wordsOrHelp(HELP);
const measures = read(VARS.measures);
const ids = words.filter((w) => w.includes('/'));
const rowIds = words.filter((w) => measures.rows.some((r) => r.id === w));
const unknown = words.filter((w) => !ids.includes(w) && !rowIds.includes(w) && !CHECKS.includes(w));
if (unknown.length) {
  console.log(`not a check, row or model: ${unknown.join(', ')}\n\n${HELP}`);
  process.exit(2);
}
const named = CHECKS.filter((c) => words.includes(c));
const chosen = named.length || rowIds.length ? named : CHECKS;

const models = modelsOf(ids);
const checks = buildChecks({ vars: VARS, kinds: read(VARS.kinds), materials: read(VARS.materials), measures });
const findings = models.flatMap((m) => modelFindings(m, checks)
  .filter((f) => chosen.includes(f.check) || rowIds.includes(f.row))
  .map((f) => ({ level: f.level, rule: f.check, id: m.id, kind: m.kind, text: f.text })));

if (chosen.includes('size') && !ids.length) {
  for (const { slug, kitCheck } of read(VARS.models).kits) {
    if (kitCheck?.level) findings.push({ level: kitCheck.level, rule: 'size', id: slug, kind: 'whole kit', text: `×${kitCheck.factor} off the size curve over ${kitCheck.kinds} kinds` });
  }
}

function worsened() {
  const { base, file, worse } = VARS.backface;
  let before;
  try {
    before = JSON.parse(execFileSync('git', ['show', `${base}:${file}`], { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })).models;
  } catch {
    console.log(`no ${base} copy of ${file}: views are not compared with it\n`);
    return [];
  }
  const after = read(file).models;
  const pct = (v) => `${(v * 100).toFixed(1)}%`;
  return models.flatMap(({ id, kind }) => {
    const [was, now] = [before[id], after[id]];
    if (!now || !was || now.hash === was.hash) return [];
    const views = now.views && was.views
      ? Object.keys({ ...now.views, ...was.views }).map((v) => [v, was.views[v] ?? 0, now.views[v] ?? 0])
      : [[now.view ?? was.view ?? 'worst', was.share, now.share]];
    return views.filter(([, a, b]) => b - a > worse)
      .map(([view, a, b]) => ({ level: 'error', rule: 'backface', id, kind, text: `view ${view} worse than ${base}: ${pct(a)} → ${pct(b)}` }));
  });
}
if (chosen.includes('backface')) findings.push(...worsened());

const single = chosen.length + rowIds.length === 1;
report(findings, `${models.length} checked`, single && chosen[0] !== 'measures' ? undefined : (f) => (f.rule === 'measures' ? f.text.split(' ')[0] : f.rule));
