import { buildMaterialRules, materialFindingsFor, idUnder, materialIdsOf } from './rules.mjs';
import { read, VARS, printTally, widthsOf } from './report.mjs';

const HELP = `mat.mjs

Checks that each model carries the materials its kind asks for. Two fields on
a kind in lint/kinds.json, holding for everything under it:
mat.<material>: <subtype>   a model that carries <material> carries this
                            subtype, or any one of a list. The deepest kind
                            that sets it is read.
has: [ <material>, [<material>, ...] ]
                            a plain entry is required outright, a nested list
                            is any one of them. Every has down the chain holds.
lint/materials.json says what counts as under a material, by its tree. Also
flags a model carrying a material together with a subtype of it. Exemptions
under mat in lint/variables.json.`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const RULES = buildMaterialRules(read(VARS.kinds));
const { models } = read(VARS.models);

const materialIds = materialIdsOf(read(VARS.materials));

const findings = [];
let checked = 0;
let skipped = 0;

for (const m of models) {
  if (!m.kind || VARS.mat.exemptKinds.some((k) => idUnder(m.kind, k))) { skipped++; continue; }
  checked++;
  for (const f of materialFindingsFor(m, RULES.get(m.kind), materialIds, VARS)) {
    findings.push({ ...f, id: `${m.kit}/${m.name}`, kit: m.kit, kind: m.kind });
  }
}

findings.sort((a, b) => a.kit.localeCompare(b.kit) || a.id.localeCompare(b.id) || a.family.localeCompare(b.family));

const w = widthsOf(findings, ['id', 'kind', 'family', 'required', 'present']);

for (const f of findings) {
  console.log(
    `${f.id.padEnd(w.id)}  ${f.kind.padEnd(w.kind)}  ${f.family.padEnd(w.family)}  ` +
    `needs ${f.required.padEnd(w.required)}  has ${f.present.padEnd(w.present)}  (${f.from})`,
  );
}

printTally(findings, 'kit', { levels: false });

console.log(`\n${checked} checked, ${skipped} exempt, ${findings.length} errors`);

process.exitCode = findings.length ? 1 : 0;
