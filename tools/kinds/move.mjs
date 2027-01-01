import { readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HELP = `move.mjs old=new [old=new ...] [rules:from=to ...] [hoist:id ...] [drop:id ...] [--write]

Moves kind branches in lint/kinds.json and renames their ids in every tracked
text file outside kits/. A missing new parent is made as an empty kind.
Rules the branch inherited and would lose or change are set on its top.
rules:from=to moves the own rules of kind from onto kind to, after the moves
(to keeps a rule it already has). hoist:id lifts every rule that all
children of id hold alike, and id lacks, onto id; give it only to a kind
without own models. drop:id removes a kind that has no children and no
models. Without --write it only prints the plan. Every write is added to
tools/kinds/moves.json. Then rebuild: node catalog/tools/build-catalog.mjs,
node catalog/tools/build-thumbs.mjs, and check with tools/kinds/check.mjs.`;

const args = process.argv.slice(2);
const write = args.includes('--write');
const pairs = args.filter((a) => a.includes('=') && !a.startsWith('rules:')).map((a) => a.split('='));
const drops = args.filter((a) => a.startsWith('drop:')).map((a) => a.slice(5));
const hoists = args.filter((a) => a.startsWith('hoist:')).map((a) => a.slice(6));
const pushes = args.filter((a) => a.startsWith('rules:')).map((a) => a.slice(6).split('='));
if (!pairs.length && !pushes.length && !hoists.length && !drops.length || args.includes('--help')) { console.log(HELP); process.exit(pairs.length ? 0 : 1); }

const path = (p) => join(ROOT, p);
const readJson = (p) => JSON.parse(readFileSync(path(p), 'utf8'));
const KINDS_FILE = 'lint/kinds.json';
const TAGS_FILE = 'catalog/data/tags.json';
const LOG_FILE = 'tools/kinds/moves.json';
const BUILT = new Set(['catalog/build/catalog.json', 'catalog/build/catalog-list.json', 'catalog/build/catalog-facts.json', 'catalog/build/thumbs.json', 'catalog/build/size-curves.json',
  'catalog/build/scale-groups.json', 'catalog/app/size-curves.html', KINDS_FILE, LOG_FILE, 'catalog/data/rejects.json']);
const SETTINGS = ['lint/variables.json', 'lint/measures.json', 'lint/rules.mjs', 'catalog/tools/scale-groups.mjs',
  'catalog/tools/size-curves.mjs', 'catalog/app/chiprij.js', 'tools/hardware/find.mjs'];

const kinds = readJson(KINDS_FILE);
const SKIP = new Set(['id', 'children']);
const SIZE = ['high.min', 'high.max', 'longest.min', 'longest.max'];
const isAccum = (k) => k === 'has' || k === 'eye' || k.startsWith('palette.');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const parentOf = new Map();
const byId = new Map();
const index = () => {
  parentOf.clear(); byId.clear();
  const walk = (node, parent) => {
    byId.set(node.id, node); parentOf.set(node.id, parent);
    for (const c of node.children ?? []) walk(c, node);
  };
  for (const r of kinds.kinds) walk(r, null);
};
index();
const ancestors = (node) => { const out = []; for (let p = parentOf.get(node.id); p; p = parentOf.get(p.id)) out.push(p); return out; };

function resolveChain(chain) {
  const out = { size: {}, defaults: {}, scale: undefined, keys: {}, accum: {} };
  const owner = chain.find((n) => SIZE.some((f) => n[f] !== undefined));
  if (owner) {
    const measures = new Set(SIZE.filter((f) => owner[f] !== undefined).map((f) => f.split('.')[0]));
    for (const f of SIZE) {
      if (!measures.has(f.split('.')[0])) continue;
      const at = chain.find((n) => n[f] !== undefined);
      if (at) out.size[f] = at[f];
    }
  }
  for (const n of chain) {
    for (const [f, v] of Object.entries(n.defaults ?? {})) if (!(f in out.defaults)) out.defaults[f] = v;
    if (out.scale === undefined && n.scale) out.scale = n.scale;
    for (const [k, v] of Object.entries(n)) {
      if (SKIP.has(k) || SIZE.includes(k) || k === 'defaults' || k === 'scale') continue;
      if (isAccum(k)) {
        const list = (out.accum[k] ??= []);
        for (const item of v) if (!list.some((x) => same(x, item))) list.push(item);
      } else if (!(k in out.keys)) out.keys[k] = v;
    }
  }
  return out;
}

function carry(node, newParent) {
  const oldR = resolveChain([node, ...ancestors(node)]);
  const newChain = newParent ? [newParent, ...ancestors(newParent)] : [];
  const newR = resolveChain([node, ...newChain]);
  const set = {};
  const conflicts = [];
  if (!same(oldR.size, newR.size)) {
    if (Object.keys(oldR.size).length) Object.assign(set, oldR.size);
    else conflicts.push(`size ${JSON.stringify(newR.size)} from new parents`);
  }
  for (const f of new Set([...Object.keys(oldR.defaults), ...Object.keys(newR.defaults)])) {
    if (same(oldR.defaults[f], newR.defaults[f])) continue;
    if (oldR.defaults[f] === undefined) conflicts.push(`defaults.${f} from new parents`);
    else (set.defaults ??= { ...(node.defaults ?? {}) })[f] = oldR.defaults[f];
  }
  if (!same(oldR.scale, newR.scale)) {
    if (oldR.scale === undefined) conflicts.push('scale from new parents');
    else set.scale = oldR.scale;
  }
  for (const k of new Set([...Object.keys(oldR.keys), ...Object.keys(newR.keys)])) {
    if (same(oldR.keys[k], newR.keys[k])) continue;
    if (oldR.keys[k] === undefined) conflicts.push(`${k} from new parents`);
    else set[k] = oldR.keys[k];
  }
  for (const k of new Set([...Object.keys(oldR.accum), ...Object.keys(newR.accum)])) {
    const was = oldR.accum[k] ?? [];
    const now = newR.accum[k] ?? [];
    const missing = was.filter((x) => !now.some((y) => same(x, y)));
    if (now.some((y) => !was.some((x) => same(x, y)))) conflicts.push(`${k} gains entries from new parents`);
    if (missing.length) set[k] = [...(node[k] ?? []), ...missing];
  }
  return { set, conflicts };
}

const rebuild = (node, extra) => {
  const out = { id: node.id };
  for (const [k, v] of Object.entries(node)) if (!SKIP.has(k)) out[k] = v;
  Object.assign(out, extra);
  if (node.children) out.children = node.children;
  return out;
};

const map = new Map();
const created = [];
const plan = [];
for (const [from, to] of pairs) {
  const node = byId.get(from);
  if (!node) throw new Error(`${from} is not a kind`);
  if (byId.has(to)) throw new Error(`${to} is already a kind`);
  if (to.startsWith(`${from}-`)) throw new Error(`${to} is inside ${from}`);
  const segs = to.split('-');
  let parent = null;
  for (let i = 1; i < segs.length; i++) {
    const id = segs.slice(0, i).join('-');
    let at = byId.get(id);
    if (!at) {
      at = { id };
      if (parent) (parent.children ??= []).push(at); else kinds.kinds.push(at);
      byId.set(id, at); parentOf.set(id, parent);
      created.push(id);
    }
    parent = at;
  }
  const { set, conflicts } = carry(node, parent);
  const oldParent = parentOf.get(from);
  const siblings = oldParent ? oldParent.children : kinds.kinds;
  siblings.splice(siblings.indexOf(node), 1);
  if (oldParent && !oldParent.children.length) delete oldParent.children;
  const renamed = new Map();
  const rename = (n) => { const id = to + n.id.slice(from.length); renamed.set(n.id, id); n.id = id; for (const c of n.children ?? []) rename(c); };
  rename(node);
  const moved = rebuild(node, set);
  if (parent) (parent.children ??= []).push(moved); else kinds.kinds.push(moved);
  for (const [o, n] of renamed) {
    const origin = [...map].find(([, v]) => v === o)?.[0] ?? o;
    map.set(origin, n);
  }
  index();
  plan.push({ from, to, count: renamed.size, set, conflicts });
}

const pushed = [];
for (const [from, to] of pushes) {
  const a = byId.get(from);
  const b = byId.get(to);
  if (!a || !b) throw new Error(`rules:${from}=${to}: no such kind`);
  const keys = Object.keys(a).filter((k) => !SKIP.has(k));
  const kept = keys.filter((k) => b[k] !== undefined);
  const extra = Object.fromEntries(keys.filter((k) => b[k] === undefined).map((k) => [k, a[k]]));
  for (const k of keys) delete a[k];
  const nb = rebuild(b, extra);
  const parent = parentOf.get(to);
  const list = parent ? parent.children : kinds.kinds;
  list[list.indexOf(b)] = nb;
  index();
  pushed.push({ from, to, keys, kept });
}

const hoisted = [];
for (const id of hoists) {
  const a = byId.get(id);
  if (!a?.children?.length) throw new Error(`hoist:${id}: no such kind with children`);
  const keys = Object.keys(a.children[0]).filter((k) => !SKIP.has(k) && a[k] === undefined
    && a.children.every((c) => same(c[k], a.children[0][k])));
  const extra = Object.fromEntries(keys.map((k) => [k, a.children[0][k]]));
  for (const c of a.children) for (const k of keys) delete c[k];
  const na = rebuild(a, extra);
  const parent = parentOf.get(id);
  const list = parent ? parent.children : kinds.kinds;
  list[list.indexOf(a)] = na;
  index();
  hoisted.push({ id, keys });
}

const tagsNow = readJson(TAGS_FILE);
for (const id of drops) {
  const a = byId.get(id);
  if (!a || a.children?.length) throw new Error(`drop:${id}: no such kind, or it has children`);
  if (tagsNow.tags.find((t) => t.type === 'kind' && t.id === id)?.models?.length) throw new Error(`drop:${id}: it has models`);
  const parent = parentOf.get(id);
  const list = parent ? parent.children : kinds.kinds;
  list.splice(list.indexOf(a), 1);
  if (parent && !parent.children.length) delete parent.children;
  index();
}

const files = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8' }).split('\n')
  .filter((f) => f && !f.startsWith('kits/') && /\.(mjs|js|json|html|md)$/.test(f) && !BUILT.has(f));
const TOKEN = /(?<![\w/-])(['"`]|kind:)?([a-z]+(?:-[a-z0-9]+)*)(?![\w:-])/g;
const PREFIX = /(['"`])([a-z]+(?:-[a-z0-9]+)*)-(['"`])/g;
const replaceIn = (text) => {
  let n = 0;
  const out = text.replace(PREFIX, (all, a, id, b) => {
    const to = map.get(id);
    if (!to || to === id) return all;
    n++;
    return `${a}${to}-${b}`;
  }).replace(TOKEN, (all, pre = '', id) => {
    const to = map.get(id);
    if (!to || to === id) return all;
    if (!id.includes('-') && !pre) return all;
    n++;
    return pre + to;
  });
  return [out, n];
};

const touched = [];
const warnings = [];
const movedOld = [...map.keys()];
const strictAncestorsOld = new Set();
for (const [from] of pairs) {
  const segs = from.split('-');
  for (let i = 1; i < segs.length; i++) strictAncestorsOld.add(segs.slice(0, i).join('-'));
}
for (const f of files) {
  const text = readFileSync(path(f), 'utf8');
  const [out, n] = replaceIn(text);
  if (n) touched.push([f, n]);
  if (SETTINGS.includes(f)) {
    for (const a of strictAncestorsOld) {
      const re = new RegExp(`(?<![\\w-])(['"\`]|kind:)${a}(?![\\w-])`);
      if (re.test(text)) warnings.push(`${f} names ${a}, a former parent of a moved branch`);
    }
  }
  if (write && n) writeFileSync(path(f), out);
}

if (write) {
  writeFileSync(path(KINDS_FILE), JSON.stringify(kinds, null, 1) + '\n');
  const tags = readJson(TAGS_FILE);
  for (const id of created) {
    const parent = id.split('-').slice(0, -1).join('-');
    const list = tags.tags;
    const at = parent ? list.findIndex((t) => t.type === 'kind' && t.id === parent) : list.findLastIndex((t) => t.type === 'kind');
    const name = id.split('-').at(-1);
    list.splice(at + 1, 0, { id, name: name[0].toUpperCase() + name.slice(1), type: 'kind', description: '', models: [] });
  }
  tags.tags = tags.tags.filter((t) => !(t.type === 'kind' && drops.includes(t.id)));
  writeFileSync(path(TAGS_FILE), JSON.stringify(tags, null, 1) + '\n');
  const displayFile = path('catalog/data/kind-display.json');
  let display = readFileSync(displayFile, 'utf8');
  for (const id of drops) display = display.replace(new RegExp(`^\\s*"${id}": \\{[^\\n]*\\},?\\n`, 'm'), '');
  JSON.parse(display);
  writeFileSync(displayFile, display);
  let log = [];
  try { log = readJson(LOG_FILE); } catch {}
  log.push({ moves: pairs.map(([from, to]) => ({ from, to })), created });
  writeFileSync(path(LOG_FILE), JSON.stringify(log, null, 1) + '\n');
}

for (const p of plan) {
  console.log(`${p.from} → ${p.to}  (${p.count} kinds)`);
  for (const [k, v] of Object.entries(p.set)) console.log(`   carry ${k} ${JSON.stringify(v)}`);
  for (const c of p.conflicts) console.log(`   ! ${c}`);
  const last = p.to.split('-').pop();
  const name = tagsNow.tags.find((t) => t.type === 'kind' && t.id === p.from)?.name ?? '';
  if (last !== p.from.split('-').pop() && !name.toLowerCase().includes(last.slice(0, 4))) console.log(`   ! named "${name}": give it a name that fits ${p.to} in ${TAGS_FILE}`);
}
for (const p of pushed) {
  console.log(`rules ${p.from} → ${p.to}: ${p.keys.join(', ')}`);
  if (p.kept.length) console.log(`   ! ${p.to} keeps its own ${p.kept.join(', ')}`);
}
for (const h of hoisted) console.log(`hoist onto ${h.id}: ${h.keys.join(', ') || 'nothing'}`);
if (drops.length) console.log(`dropped kinds: ${drops.join(', ')}`);
if (created.length) console.log(`new kinds: ${created.join(', ')}`);
for (const w of warnings) console.log(`! ${w}`);
console.log(`${touched.length} files, ${touched.reduce((s, [, n]) => s + n, 0)} ids${write ? ' rewritten' : ' to rewrite'}`);
for (const [f, n] of touched) console.log(`   ${String(n).padStart(6)}  ${f}`);
