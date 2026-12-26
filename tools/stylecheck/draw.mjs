import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = path.resolve(arg('out', 'stylecheck-out'));
const N = +arg('n', 12);
const sizes = arg('sizes', 's,m,s,l').split(',');
let seed = +arg('seed', Date.now() % 2147483647);
const exclude = (arg('exclude', '') || '').split(',').filter(Boolean);

const c = JSON.parse(fs.readFileSync(path.join(root, 'catalog/build/catalog.json')));
const K = JSON.parse(fs.readFileSync(path.join(root, 'lint/kinds.json')));
const parent = {};
const walk = (n, p) => { parent[n.id] = p; for (const ch of n.children || []) walk(ch, n.id); };
for (const k of K.kinds) walk(k, null);
const anc = k => { const a = []; while (k) { a.push(k); k = parent[k]; } return a; };
const related = (a, b) => anc(a).includes(b) || anc(b).includes(a);
const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const seen = new Set();
for (const f of exclude) for (const s of JSON.parse(fs.readFileSync(f))) for (const t of s.tiles) seen.add(t.id);
const idOf = m => m.kit + '/' + m.name;
const objs = c.models.filter(m => ['build-interior-', 'device-mechanical-instrument-musical', 'householdfurnishing-decor-', 'container-', 'resource-', 'handheldtool-', 'actor-worn-', 'infra-vehicle-'].some((r) => m.kind.startsWith(r)) && parent[m.kind] !== undefined && !seen.has(idOf(m)));
const l2 = k => anc(k).at(-2);
const draw = (pool, strict) => {
  const pick = [];
  for (const m of shuffle(pool)) {
    if (pick.some(p => p.kind === m.kind || (strict && related(p.kind, m.kind)))) continue;
    pick.push(m);
    if (pick.length === N) return pick;
  }
  return null;
};

const used = new Set();
const sets = [];
for (const size of sizes) {
  let got = null;
  for (const br of shuffle([...new Set(objs.map(m => l2(m.kind)))])) {
    if (used.has(br + size)) continue;
    const pool = objs.filter(m => l2(m.kind) === br && m.size === size && !seen.has(idOf(m)));
    for (const [strict, how] of [[true, 'branch'], [false, 'branch, parent/child allowed']]) {
      const p = draw(pool, strict);
      if (p) { got = { group: br, how, p }; break; }
    }
    if (got) { used.add(br + size); break; }
  }
  if (!got) {
    const pool = objs.filter(m => m.size === size && !seen.has(idOf(m)));
    got = { group: 'obj', how: 'all obj', p: draw(pool, true) || draw(pool, false) };
  }
  if (!got.p) throw new Error('not enough models for size ' + size);
  got.p.forEach(m => seen.add(idOf(m)));
  sets.push({ branch: got.group, how: got.how, size, tiles: got.p.map(m => ({ id: idOf(m), kind: m.kind, file: path.join(root, 'kits/workfiles', m.kit, m.name + '.glb') })) });
}

fs.mkdirSync(out, { recursive: true });
execFileSync('node', [path.join(root, 'tools/renders/render.mjs'), ...sets.flatMap(s => s.tiles.map(t => t.file)), '--out', path.join(out, 'r'), '--modes', 'pbr', '--views', 'iso', '--width', '360', '--height', '360', '--ss', '2', '--bg', '#eef0f2'], { stdio: 'ignore' });
const cols = Math.ceil(Math.sqrt(N));
sets.forEach((s, i) => {
  const args = [];
  s.tiles.forEach((t, j) => {
    const name = t.id.split('/')[1];
    const dir = [t.id.replace('/', '__'), name].map(d => path.join(out, 'r', d)).find(fs.existsSync);
    t.png = path.join(dir, 'pbr_iso.png');
    args.push('(', t.png, '-gravity', 'NorthWest', '-pointsize', '36', '-fill', '#333', '-annotate', '+12+6', String(j + 1), ')');
  });
  execFileSync('montage', [...args, '-tile', cols + 'x' + Math.ceil(N / cols), '-geometry', '+3+3', '-background', '#ccc', path.join(out, 'sheet' + (i + 1) + '.png')]);
});
fs.writeFileSync(path.join(out, 'draw.json'), JSON.stringify(sets, null, 1));

const md = fs.readFileSync(path.join(root, 'tools/stylecheck/prompt.md'), 'utf8');
const style = fs.readFileSync(path.join(root, 'docs/style_brief.md'), 'utf8').trim();
const prompt = md.split('```\n')[1]
  .replaceAll('{sheet paths}', sets.map((_, i) => path.join(out, 'sheet' + (i + 1) + '.png')).join('\n'))
  .replaceAll('{S}', String(sets.length))
  .replaceAll('{N-1}', String(N - 1))
  .replaceAll('{N}', String(N))
  .replace('{style}', () => style);
fs.writeFileSync(path.join(out, 'prompt.txt'), prompt);
for (const s of sets) console.log(s.size, s.branch, '(' + s.how + ')', s.tiles.map(t => t.id).join(' | '));
console.log('prompt:', path.join(out, 'prompt.txt'));
