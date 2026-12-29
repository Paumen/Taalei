import { readFileSync, writeFileSync, existsSync, renameSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HELP = `rename.mjs <pairs.json | kit/old=new ...> [--words] [--write]

Renames workfiles, and their ids in every tracked text file here and in
../lp-sources (scenes) when it is cloned. pairs.json is a list of
["kit/old", "new"]. A part inside the glb named after the file is renamed too.
--words keeps the old name as search words of the model in
catalog/data/search-words.json, unless a row under "words" already covers it.
Every rename is logged in catalog/data/old-names.json: the model, and all names
it had before, oldest first.
Without --write it only prints the plan. Naming rules: docs/names.md.
Then rebuild: node catalog/tools/build-catalog.mjs, node catalog/tools/build-thumbs.mjs,
and rebuild the scenes it lists.`;

const args = process.argv.slice(2);
const write = args.includes('--write');
const inputs = args.filter((a) => !a.startsWith('--'));
if (!inputs.length || args.includes('--help')) { console.log(HELP); process.exit(inputs.length ? 0 : 1); }

const pairs = inputs.flatMap((a) => (a.includes('=') ? [a.split('=')] : JSON.parse(readFileSync(a, 'utf8'))));
const glbPath = (id) => join(ROOT, 'kits/workfiles', `${id}.glb`);
const map = new Map();
for (const [id, name] of pairs) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) throw new Error(`${name} is not lower case words with hyphens`);
  if (!existsSync(glbPath(id))) throw new Error(`${id} is not a workfile`);
  if (map.has(id)) throw new Error(`${id} is given twice`);
  map.set(id, `${id.split('/')[0]}/${name}`);
}
const targets = new Set(map.values());
if (targets.size !== map.size) throw new Error('two models get the same name');
for (const [id, to] of map) if (existsSync(glbPath(to)) && !map.has(to)) throw new Error(`${id}: ${to} already exists`);

const kits = [...new Set([...map.keys()].map((id) => id.split('/')[0]))].join('|');
const ID = new RegExp(`(?<![a-z0-9-])(?:${kits})/[a-z0-9]+(?:-[a-z0-9]+)*(?![a-z0-9-])`, 'g');
const REJECTS = 'catalog/data/rejects.json';
const TEXT = /\.(json|mjs|js|html|md|txt|yml|css)$/;
const sources = resolve(ROOT, '..', 'lp-sources');
const edits = [];
for (const repo of [ROOT, sources]) {
  if (!existsSync(join(repo, '.git'))) { console.log(`! ${repo} is not cloned: its scenes keep the old names`); continue; }
  const files = execFileSync('git', ['-C', repo, 'ls-files', '-z'], { maxBuffer: 1 << 28 }).toString().split('\0');
  for (const f of files) {
    if (!TEXT.test(f) || f.startsWith('kits/workfiles/') || f === REJECTS || !existsSync(join(repo, f))) continue;
    const text = readFileSync(join(repo, f), 'utf8');
    let count = 0;
    const out = text.replace(ID, (id) => { const to = map.get(id); if (to) count++; return to ?? id; });
    if (count) edits.push({ path: join(repo, f), out, count });
  }
}

console.log(`${map.size} models`);
for (const e of edits) console.log(`  ${e.count} in ${e.path}`);
if (!write) process.exit(0);

for (const e of edits) writeFileSync(e.path, e.out);

const hashes = new Map();
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
for (const [id, to] of map) {
  const buf = readFileSync(glbPath(id));
  const size = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + size));
  const [old, name] = [id, to].map((x) => x.split('/')[1]);
  let out = buf;
  let hits = 0;
  for (const part of [...(json.nodes ?? []), ...(json.meshes ?? [])]) if (part.name === old) { part.name = name; hits++; }
  if (hits) {
    let text = Buffer.from(JSON.stringify(json));
    text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 0x20)]);
    const head = Buffer.from(buf.subarray(0, 20));
    head.writeUInt32LE(text.length, 12);
    out = Buffer.concat([head, text, buf.subarray(20 + size)]);
    out.writeUInt32LE(out.length, 8);
  }
  hashes.set(to, [sha(buf), sha(out)]);
  writeFileSync(`${glbPath(id)}.renaming`, out);
}
for (const id of map.keys()) rmSync(glbPath(id));
for (const [id, to] of map) renameSync(`${glbPath(id)}.renaming`, glbPath(to));

const tile = (id, end) => join(ROOT, 'kits/.cache/thumbs', `${id}${end}`);
for (const end of ['.png', '.flat.png']) {
  for (const id of map.keys()) if (existsSync(tile(id, end))) renameSync(tile(id, end), tile(id, `${end}.renaming`));
  for (const [id, to] of map) {
    rmSync(tile(to, end), { force: true });
    if (existsSync(tile(id, `${end}.renaming`))) renameSync(tile(id, `${end}.renaming`), tile(to, end));
  }
}

for (const [file, key] of [['thumbs', 'glb'], ['backfaces', 'hash']]) {
  const path = join(ROOT, 'catalog/build', `${file}.json`);
  const data = JSON.parse(readFileSync(path, 'utf8'));
  for (const [id, [was, now]] of hashes) {
    const entry = data.models[id];
    if (entry && was.startsWith(entry[key])) entry[key] = now.slice(0, entry[key].length);
  }
  writeFileSync(path, JSON.stringify(data, null, 1) + '\n');
}

{
  const path = join(ROOT, 'catalog/data/old-names.json');
  const data = JSON.parse(readFileSync(path, 'utf8'));
  for (const [id, to] of map) {
    const old = id.split('/')[1];
    const list = (data.models[to] ??= []);
    if (old !== to.split('/')[1] && !list.includes(old)) list.push(old);
  }
  const rows = Object.entries(data.models).sort(([a], [b]) => a.localeCompare(b));
  writeFileSync(path, `{\n "note": ${JSON.stringify(data.note)},\n "models": {\n${rows.map(([id, names]) => `  ${JSON.stringify(id)}: ${JSON.stringify(names)}`).join(',\n')}\n }\n}\n`);
}

if (args.includes('--words')) {
  const path = join(ROOT, 'catalog/data/search-words.json');
  const data = JSON.parse(readFileSync(path, 'utf8'));
  const has = (text, phrase) => ` ${text} `.includes(` ${phrase} `);
  const plain = (name) => name.replace(/(-(\d+|[a-z]))+$/, '').replaceAll('-', ' ') || name;
  for (const [id, to] of map) {
    const old = plain(id.split('/')[1]);
    const name = plain(to.split('/')[1]);
    let rest = old;
    for (const [word, also] of Object.entries(data.words)) {
      if (!has(name, word.replaceAll('-', ' '))) continue;
      for (const a of also) rest = ` ${rest} `.replace(` ${a} `, ' ').trim();
    }
    if (rest.split(' ').every((w) => !w || has(name, w))) continue;
    const list = (data.models[to] ??= []);
    if (!list.includes(old)) list.push(old);
  }
  data.models = Object.fromEntries(Object.entries(data.models).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(path, JSON.stringify(data, null, 1).replace(/\[\n\s+([^\][]*?)\n\s+\]/g, (_, x) => `[${x.replace(/\n\s+/g, ' ')}]`) + '\n');
}
