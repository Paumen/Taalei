import { buildPalettes, paletteFindingsFor, idUnder, materialIdsOf } from './rules.mjs';
import { read, VARS, printTally, widthsOf } from './report.mjs';

const HELP = `palette.mjs

Checks that each model's bands fit the palettes of the materials it carries.
bands on a material in lint/materials.json lists the bands it may draw from,
and holds for its subtypes unless they set their own.
bands.<size>        on the same node, wins over bands for a model of that size.
palette.<material>  on a kind in lint/kinds.json, adds bands to that
                    material's own palette, not its subtypes', for that kind
                    and below; a list on a kind below replaces it there.
A model passes when it shows at least one band from the list. A list with
transparent is not checked. Exemptions under palette in lint/variables.json.`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const MATERIALS = read(VARS.materials);
const KINDS = read(VARS.kinds);
const PALETTES = buildPalettes(MATERIALS, KINDS);
const { models } = read(VARS.models);

const materialIds = materialIdsOf(MATERIALS);

const findings = [];
let checked = 0;
let skipped = 0;

for (const m of models) {
  if (!m.kind || VARS.palette.exemptKinds.some((k) => idUnder(m.kind, k))) { skipped++; continue; }
  checked++;
  for (const f of paletteFindingsFor(m, PALETTES, materialIds, VARS)) {
    findings.push({ ...f, id: `${m.kit}/${m.name}`, kit: m.kit, kind: m.kind });
  }
}

findings.sort((a, b) => a.kit.localeCompare(b.kit) || a.id.localeCompare(b.id) || a.material.localeCompare(b.material));

const w = widthsOf(findings, ['id', 'kind', 'material', 'wants']);

for (const f of findings) {
  console.log(
    `${f.id.padEnd(w.id)}  ${f.kind.padEnd(w.kind)}  ${f.material.padEnd(w.material)}  ` +
    `wants ${f.wants.padEnd(w.wants)}  has ${f.has}`,
  );
}

printTally(findings, 'kit', { levels: false });

console.log(`\n${checked} checked, ${skipped} exempt, ${findings.length} errors`);

process.exitCode = findings.length ? 1 : 0;
