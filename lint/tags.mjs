import { facesUp, glbOf, modelsOf, read, report, VARS, wordsOrHelp } from './report.mjs';
import { buildKindFields, idUnder } from './rules.mjs';

const HELP = `tags.mjs

Checks tags and variant groups against the models.
T05       every model tagged special has a reason under reasons of that tag in
          catalog/data/tags.json, and every reason a tagged model. An error.
T13       the building grid. All are warnings.
          - a model of a kind with grid in lint/kinds.json, in a kit of
            lint/grid.json, has a grid tag; grid.exemptTags and the
            grid.exemptWords in a name (corners, end caps, eaves) need none.
          - from 2 up a size is whole.
          - its size is within grid.tolerance of the tag. Two numbers are
            width × depth on grid.flatKinds and width × height elsewhere, three
            are width × depth × height, h is the height.
          - on grid.standKinds the height is the highest level you can stand
            on: within grid.standTolerance of the tag, which is 0.5, 1 or 2.
            A top step may sit one step below the floor it leads to.
            A level counts when it covers the share of the footprint, or of the
            largest level, that grid.standKinds gives. grid.exemptStand lists the exceptions.
D09       a recolour group holds one kind. A warning.
Settings are grid and variantTypes in lint/variables.json.`;

wordsOrHelp(HELP);
const { variants } = read(VARS.models);
const byId = new Map(modelsOf().map((m) => [m.id, m]));
const findings = [];
const add = (level, rule, id, text) => findings.push({ level, rule, id, text });

const special = read('catalog/data/tags.json').tags.find((t) => t.id === 'special');
for (const id of special.models) if (!special.reasons[id]) add('error', 'T05', id, 'special without a reason');
for (const id of Object.keys(special.reasons)) if (!special.models.includes(id)) add('error', 'T05', id, 'a reason, but not special');

const { tolerance, flatKinds, standKinds, standTolerance, standHeights, exemptStand, exemptTags, exemptWords } = VARS.grid;
const FIELDS = buildKindFields(read(VARS.kinds));
const gridKits = read('lint/grid.json');
const exemptName = new RegExp(`(^|-)(${exemptWords.join('|')})(-|$)`);
const STAND_BAND = 0.06;

function standHeight(m, share) {
  const faces = facesUp(glbOf(m), 0.9).sort((a, b) => b.y - a.y);
  const levels = faces.map(({ y }) => ({ y, area: faces.reduce((s, f) => s + (f.y <= y && f.y > y - STAND_BAND ? f.area : 0), 0) }));
  const need = share.footprint ? share.footprint * m.wdh[0] * m.wdh[1] : share.largest * Math.max(...levels.map((l) => l.area));
  return levels.find((l) => l.area >= need)?.y;
}

let gridded = 0;
for (const [id, m] of byId) {
  const tag = m.tags.find((t) => t.startsWith('grid-'));
  if (!tag) {
    if (FIELDS.get(m.kind)?.grid?.value && gridKits[m.kit] && !m.tags.some((t) => exemptTags.includes(t)) && !exemptName.test(m.name)) {
      add('warning', 'T13', id, `no grid tag, measures ${m.wdh.map((v) => v.toFixed(2)).join(' × ')}`);
    }
    continue;
  }
  gridded++;
  const steps = tag.slice('grid-'.length).replace('h', '').split('x').map((n) => Number(n.replace('-', '.')));
  if (steps.some((n) => n > 2 && n % 1)) add('warning', 'T13', id, `${tag}: from 2 up only whole sizes`);
  const [w, d, high] = m.wdh;
  const [long, short] = [Math.max(w, d), Math.min(w, d)];
  const stand = steps.length === 3 && Object.entries(standKinds).find(([k]) => idUnder(m.kind, k));
  if (stand && !exemptStand.includes(id)) {
    const at = standHeight(m, stand[1]);
    if (!standHeights.includes(steps[2]) || at === undefined || steps[2] - at > standTolerance.below + 1e-9 || at - steps[2] > standTolerance.above + 1e-9) {
      add('warning', 'T13', id, `${tag}, but you stand at ${at?.toFixed(2) ?? 'no level'}`);
    }
  }
  const size = tag.startsWith('grid-h') ? [high]
    : steps.length === 3 ? [long, short, ...(stand ? [] : [high])]
      : flatKinds.some((k) => idUnder(m.kind, k)) ? [long, short] : [long, high];
  if (steps.length === 3 || size[1] === short) steps.splice(0, 2, Math.max(steps[0], steps[1]), Math.min(steps[0], steps[1]));
  if (size.some((v, i) => Math.abs(v - steps[i]) > tolerance * steps[i] + 1e-9)) {
    add('warning', 'T13', id, `${tag}, but measures ${size.map((v) => v.toFixed(2)).join(' × ')}`);
  }
}

const groups = variants.filter((g) => VARS.variantTypes[g.type]);
for (const g of groups) {
  const kinds = [...new Set(g.members.map((id) => byId.get(id)?.kind))];
  if (kinds.length > 1) add('warning', VARS.variantTypes[g.type], g.id, `one group, ${kinds.length} kinds: ${kinds.join(', ')}`);
}

report(findings, `${special.models.length} special, ${gridded} on the grid, ${groups.length} groups checked`, (f) => f.rule);
