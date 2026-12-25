import { buildLimits, tpuFindingsFor } from './rules.mjs';
import { read, VARS, printTally, widthsOf } from './report.mjs';

const HELP = `tpu.mjs

Checks each model's tri budget: tris per unit of footprint x height, each
floored so a small model is not read as dense, against tpu.max of its kind in
lint/kinds.json. A limit set on a kind holds for everything under it; the
deepest one is read. Past it by no more than warnBand is a warning, further an
error. tpu.tagFactors in lint/variables.json multiplies the budget per tag
(hero 2); tpu.exemptTags and exemptKinds are left out.
Checks each model's total tris against tris.max in lint/variables.json, for
every tag and every kind outside tris.exemptKinds; tris.tagFactors multiplies
it (hero 2).`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const LIMITS = buildLimits(read(VARS.kinds));
const { models } = read(VARS.models);

const findings = [];
let checked = 0;
let skipped = 0;

for (const m of models) {
  if (!m.kind) { skipped++; continue; }
  checked++;
  for (const f of tpuFindingsFor(m, LIMITS.get(m.kind), VARS)) {
    findings.push({ ...f, id: `${m.kit}/${m.name}`, kit: m.kit, kind: m.kind, tris: m.tris });
  }
}

findings.sort((a, b) => a.kit.localeCompare(b.kit) || a.id.localeCompare(b.id));

const w = widthsOf(findings, ['id', 'kind', 'measure']);

for (const f of findings) {
  console.log(
    `${f.level.padEnd(7)}  ${f.id.padEnd(w.id)}  ${f.kind.padEnd(w.kind)}  ` +
    `${f.measure.padEnd(w.measure)}  ${String(f.value).padStart(6)}  max ${String(f.limit).padStart(5)}  ${String(f.tris).padStart(6)} tris  (${f.from})`,
  );
}

printTally(findings, 'kit');

const errors = findings.filter((f) => f.level === 'error').length;
const warnings = findings.length - errors;
console.log(`\n${checked} checked, ${skipped} without a kind, ${warnings} warnings, ${errors} errors`);

process.exitCode = errors ? 1 : 0;
