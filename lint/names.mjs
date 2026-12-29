import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { read, VARS } from './report.mjs';

const HELP = `names.mjs [ids]

Checks model names against docs/names.md, read from the files in kits/workfiles.
Errors    lower case words with hyphens, a number with a zero in front, an
          ending -a, a colour letter without a first colour, an ending -1
          without a second model, a series that does not start at 1, a word
          to avoid, and a word written joined or as a known typo.
Warnings  an ending letter on a model that differs in size from the first of
          its series: a letter is another colour, a number another shape. Sizes
          come from catalog/build/catalog.json.
Settings are names in lint/variables.json; joined words come from
catalog/data/search-words.json. Fix with node tools/names/rename.mjs.`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const { avoid, words, sizeTolerance } = VARS.names;
const sizes = new Map(read(VARS.models).models.map((m) => [`${m.kit}/${m.name}`, m.wdh]));
const FILES = join(dirname(fileURLToPath(import.meta.url)), '..', 'kits/workfiles');
const byId = new Map(readdirSync(FILES, { withFileTypes: true }).filter((d) => d.isDirectory())
  .flatMap((d) => readdirSync(join(FILES, d.name)).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4))
    .map((name) => [`${d.name}/${name}`, { name, wdh: sizes.get(`${d.name}/${name}`) }])));

const wrong = new Map(Object.entries(avoid));
for (const [word, also] of Object.entries(read(words).words)) {
  for (const a of also) if (a !== word && a === word.replaceAll('-', '')) wrong.set(a, word);
}
for (const typo of ['salloon:saloon', 'seperate:separate', 'lollypop:lollipop']) wrong.set(...typo.split(':'));

const series = new Map();
for (const id of byId.keys()) {
  const base = id.replace(/-(\d+|[a-z])$/, '');
  if (base !== id) series.set(base, (series.get(base) ?? 0) + 1);
}

let errors = 0, warnings = 0;
const say = (level, id, text) => {
  if (only.length && !only.includes(id)) return;
  if (level === 'error') errors++; else warnings++;
  console.log(`${level}  ${id}  ${text}`);
};

for (const [id, m] of byId) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(m.name)) say('error', id, 'not lower case words with hyphens');
  if (/-0\d/.test(m.name)) say('error', id, 'a zero in front of a number');
  const [, base, end] = id.match(/^(.*)-(\d+|[a-z])$/) ?? [];
  if (end === 'a') say('error', id, `the first colour has no letter, use ${base.split('/')[1]}`);
  if (/^[b-f]$/.test(end) && !byId.has(base)) say('error', id, `no first colour, use ${base.split('/')[1]}`);
  if (byId.has(`${id}-2`) && !byId.has(`${id}-1`)) say('error', id, `the first of a series, use ${m.name}-1`);
  if (byId.has(`${id}-1`)) say('error', id, `next to ${m.name}-1, use the next free number`);
  if (end === '1' && series.get(base) === 1 && !byId.has(base)) {
    const sub = [...byId.keys()].some((x) => x !== id && x.startsWith(`${id}-`) || x.startsWith(`${base}-`) && x !== id);
    if (!sub) say('error', id, `no second one, use ${base.split('/')[1]}`);
  }
  for (const [word, use] of wrong) {
    if (`-${m.name}-`.includes(`-${word}-`)) say('error', id, use ? `${use}, not ${word}` : `leave out ${word}`);
  }
  if (/^[b-z]$/.test(end)) {
    const first = byId.get(base) ?? byId.get(`${base}-a`);
    const off = first?.wdh && m.wdh?.some((v, i) => Math.abs(v - first.wdh[i]) > sizeTolerance * Math.max(...first.wdh));
    if (off) say('warning', id, `another size than ${first.name}: a number, not a letter`);
  }
}
console.log(`\n${byId.size} checked, ${warnings} warnings, ${errors} errors`);
process.exitCode = errors ? 1 : 0;
