import { buildPalettes, buildKindBands, kindBandFindingsFor, idUnder, materialIdsOf } from './rules.mjs';
import { read, VARS, printTally, widthsOf } from './report.mjs';

const HELP = `bands.mjs

Checks that each model shows the bands its kind may draw from. Two fields on a
kind in lint/kinds.json, holding for everything under it; the deepest kind
that sets one is read:
band.<material>: [ <band>, ... ]   for a model of the kind carrying <material>
band: [ <band>, ... ]              for every model of the kind
band.<material> says when the list applies, not which bands belong to that
material. A list of lists holds when every inner list holds. A model passes
when it shows at least one band from the list. Exemptions under bands in
lint/variables.json.`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const MATERIALS = read(VARS.materials);
const KINDS = read(VARS.kinds);
const PALETTES = buildPalettes(MATERIALS, KINDS);
const RULES = buildKindBands(KINDS);
const { models } = read(VARS.models);

const materialIds = materialIdsOf(MATERIALS);

const findings = [];
let checked = 0;
let skipped = 0;

for (const m of models) {
  if (!m.kind || VARS.bands.exemptKinds.some((k) => idUnder(m.kind, k))) { skipped++; continue; }
  checked++;
  for (const f of kindBandFindingsFor(m, RULES.get(m.kind), PALETTES, materialIds, VARS)) {
    findings.push({ ...f, id: `${m.kit}/${m.name}`, kit: m.kit, kind: m.kind });
  }
}

findings.sort((a, b) => a.kit.localeCompare(b.kit) || a.id.localeCompare(b.id) || a.material.localeCompare(b.material));

const w = widthsOf(findings, ['id', 'kind', 'material', 'wants', 'has']);

for (const f of findings) {
  console.log(
    `${f.id.padEnd(w.id)}  ${f.kind.padEnd(w.kind)}  ${f.material.padEnd(w.material)}  ` +
    `wants ${f.wants.padEnd(w.wants)}  has ${f.has.padEnd(w.has)}  (${f.from})`,
  );
}

printTally(findings, 'kit', { levels: false });

console.log(`\n${checked} checked, ${skipped} exempt, ${findings.length} errors`);

process.exitCode = findings.length ? 1 : 0;
