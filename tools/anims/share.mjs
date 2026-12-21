import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGlb, writeGlb, shareableBytes, viewHash, ANIMS } from '../../catalog/tools/glb.mjs';

const HELP = `share.mjs: store animation and skinned shape data used by more than one workfile once, in kits/anims.
  node tools/anims/share.mjs [--dry]
Workfiles that move the same nodes form a group, and groups holding the same piece of data
of 1 KB or more join; data two or more of them hold goes into one kits/anims/<group>.bin
that they point to, named in tools/anims/names.json by one model of the group. Rewrites kits/anims and the animated workfiles. writeGlb points a workfile at
that data whenever it writes one.`;

const args = process.argv.slice(2);
if (args.includes('--help')) { console.log(HELP); process.exit(0); }
const dry = args.includes('--dry');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const WORK = join(ROOT, 'kits/workfiles');
const NAMES = Object.entries(JSON.parse(readFileSync(join(ROOT, 'tools/anims/names.json'), 'utf8')));
const id = (m) => relative(WORK, m.file).replace(/\.glb$/, '');

const files = [];
const walk = (d) => { for (const f of readdirSync(d).sort()) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (f.endsWith('.glb')) files.push(p); } };
walk(WORK);

const keyed = new Map();
for (const file of files) {
  const glb = readGlb(file);
  const { json, bin } = glb;
  if (!json.animations?.length) continue;
  const key = [...new Set(json.animations.flatMap((a) => a.channels.map((c) => `${json.nodes[c.target.node].name}.${c.target.path}`)))].sort().join('|');
  const views = new Map(shareableBytes(json, bin).map((bytes) => [viewHash(bytes), bytes]));
  if (!keyed.has(key)) keyed.set(key, []);
  keyed.get(key).push({ file, glb, views });
}

const lists = [...keyed.values()];
const parent = lists.map((_, i) => i);
const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
const owner = new Map();
lists.forEach((members, i) => {
  for (const m of members) for (const [h, bytes] of m.views) {
    if (bytes.length < 1024) continue;
    if (owner.has(h)) parent[find(i)] = find(owner.get(h));
    else owner.set(h, i);
  }
});
const groups = new Map();
lists.forEach((members, i) => {
  const root = find(i);
  if (!groups.has(root)) groups.set(root, []);
  groups.get(root).push(...members);
});

const index = {};
const bins = new Map();
for (const members of groups.values()) {
  if (members.length < 2) continue;
  const count = new Map();
  for (const m of members) for (const h of m.views.keys()) count.set(h, (count.get(h) ?? 0) + 1);
  const shared = [...count].filter(([, n]) => n > 1).map(([h]) => h).sort();
  if (!shared.length) continue;
  const named = NAMES.filter(([, model]) => members.some((m) => id(m) === model)).map(([n]) => n);
  if (named.length !== 1) console.log(`${named.length ? `one group has ${named.join(', ')}` : `unnamed group of ${id(members[0])}`}: fix tools/anims/names.json`);
  const name = `${named[0] ?? id(members[0]).replace('/', '-')}.bin`;
  const parts = [];
  let size = 0;
  index[name] = shared.map((h) => {
    const bytes = members.find((m) => m.views.has(h)).views.get(h);
    const pad = (4 - (size % 4)) % 4;
    if (pad) { parts.push(Buffer.alloc(pad)); size += pad; }
    parts.push(bytes);
    size += bytes.length;
    return [h, size - bytes.length, bytes.length];
  });
  bins.set(name, Buffer.concat(parts));
  console.log(`${name}: ${members.length} models, ${(size / 1024).toFixed(0)} KB`);
}

const all = [...groups.values()].flat();
const before = all.reduce((a, m) => a + statSync(m.file).size, 0);
console.log(`${bins.size} shared files, ${all.length} animated workfiles`);
if (dry) process.exit(0);

if (existsSync(ANIMS)) rmSync(ANIMS, { recursive: true });
mkdirSync(ANIMS, { recursive: true });
for (const [name, data] of bins) writeFileSync(join(ANIMS, name), data);
writeFileSync(join(ANIMS, 'index.json'), `${JSON.stringify(index)}\n`);
for (const m of all) writeGlb(m.file, m.glb.json, m.glb.bin, writeFileSync);
const after = all.reduce((a, m) => a + statSync(m.file).size, 0) + [...bins.values()].reduce((a, b) => a + b.length, 0);
console.log(`animated workfiles: ${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB with kits/anims`);
