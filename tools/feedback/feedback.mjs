#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { factsOf, format, merge, parse, sections, split } from '../../catalog/app/feedback.mjs';

const ISSUE = 'repos/Paumen/Taalei/issues/1475';
const USAGE = `node tools/feedback/feedback.mjs list
node tools/feedback/feedback.mjs done --read=<read time from list> <kit/model | full key> ...
node tools/feedback/feedback.mjs done --met`;

const gh = (args, input) => execFileSync('gh', ['api', ISSUE, ...args], { encoding: 'utf8', input });
const load = () => parse(JSON.parse(gh([])).body);

const [command, ...args] = process.argv.slice(2);
const wanted = args.filter((arg) => !arg.startsWith('--'));
const read = Date.parse(args.find((arg) => arg.startsWith('--read='))?.slice(7) ?? '');
const metOnly = args.includes('--met');

const catalog = JSON.parse(readFileSync(new URL('../../catalog/build/catalog.json', import.meta.url), 'utf8'));
const kinds = new Set(catalog.tags.filter((t) => t.type === 'kind').map((t) => t.id));
const facts = factsOf(catalog.models.map((m) => ({ ...m, id: m.id ?? `${m.kit}/${m.name}` })));

if (command === 'list') {
  const time = new Date().toISOString();
  const { open, met } = split(load(), facts, kinds);
  console.log(JSON.stringify({ read: time, ...sections(open), alreadyMet: Object.keys(met) }, null, 1));
} else if (command === 'done' && (metOnly || (wanted.length && read))) {
  const entries = load();
  const { open, met } = split(entries, facts, kinds);
  const picked = metOnly
    ? Object.entries(met)
    : Object.entries({ ...open, ...met }).filter(([key]) => wanted.includes(key) || wanted.includes(key.split('|')[1]));
  const closing = picked.filter(([, [time]]) => metOnly || time <= read);
  const closed = Object.fromEntries(closing.map(([key, [time]]) => [key, [time + 1, null]]));
  if (closing.length) gh(['-X', 'PATCH', '--input', '-'], JSON.stringify({ body: format(merge(entries, closed)) }));
  for (const [key] of closing) console.log(`done ${key}`);
  for (const [key] of picked) if (!closed[key]) console.log(`kept ${key}: changed after it was read`);
  for (const name of wanted) if (!picked.some(([key]) => key === name || key.split('|')[1] === name)) console.log(`not found ${name}`);
} else {
  console.error(USAGE);
  process.exit(1);
}
