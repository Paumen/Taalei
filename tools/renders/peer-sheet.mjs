import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { copyGlb } from '../../catalog/tools/glb.mjs';
import { describe, fileOf, kindOf, peersOf } from '../edit/colour/kind-colours.mjs';

const HELP = `peer-sheet.mjs --out <folder> <kit/model>[=peer,peer,...] [...]

Renders each model above 4 catalogue models of its kind, all at one scale, from
the corner, the front and the back, as <out>/<model>.png, and writes its colours
against all its peers to <out>/<model>.txt (kind-colours.mjs show).
Peers come from other kits, one per kit where possible, and from the kind above
when the kind has fewer than 4. Name them after = when the kind is mixed and the
picked ones are another sort of thing.`;

const args = process.argv.slice(2);
const at = args.indexOf('--out');
const out = at < 0 ? null : resolve(args[at + 1]);
const models = args.filter((a, i) => !a.startsWith('--') && i !== at + 1);
if (!out || !models.length) {
  console.log(HELP);
  process.exit(args.includes('--help') ? 0 : 1);
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = promisify(execFile);

function pick(id) {
  const chosen = [];
  for (let kind = kindOf(id); kind && chosen.length < 4; kind = kind.includes('-') ? kind.slice(0, kind.lastIndexOf('-')) : '') {
    const rest = peersOf(id, kind).filter((p) => !chosen.includes(p));
    const words = new Set(id.split('/')[1].split('-'));
    const like = (p) => p.split('/')[1].split('-').filter((w) => words.has(w)).length;
    rest.sort((a, b) => like(b) - like(a));
    const kits = new Set(chosen.map((p) => p.split('/')[0]));
    for (const fresh of [true, false]) for (const p of rest) {
      if (chosen.length === 4 || chosen.includes(p) || (fresh && kits.has(p.split('/')[0]))) continue;
      chosen.push(p);
      kits.add(p.split('/')[0]);
    }
  }
  return chosen;
}

async function sheet(arg) {
  const [id, named] = arg.split('=');
  const peers = named ? named.split(',') : pick(id);
  const name = id.split('/')[1];
  const dir = resolve(out, `.${name}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(resolve(dir, 'Textures'), { recursive: true });
  copyFileSync(resolve(ROOT, 'kits', 'colormap.png'), resolve(dir, 'Textures', 'colormap.png'));
  copyGlb(fileOf(id), resolve(dir, `1-NEW-${name}.glb`));
  peers.forEach((p, i) => copyGlb(fileOf(p), resolve(dir, `${i + 2}-${p.replace('/', '_')}.glb`)));
  await run('node', [resolve(ROOT, 'tools/renders/render.mjs'), dir, '--out', resolve(dir, 'out'), '--views', 'iso,front,back', '--sheet', '--sheet-only', '--lock-scale', '--sheet-cols', '3', '--sheet-tile', '400']);
  copyFileSync(resolve(dir, 'out', 'sheet.png'), resolve(out, `${name}.png`));
  writeFileSync(resolve(out, `${name}.txt`), `${describe(id)}\n  on the sheet: ${peers.join(', ')}\n`);
  rmSync(dir, { recursive: true, force: true });
  console.log(`${id}: ${peers.join(', ')}`);
}

mkdirSync(out, { recursive: true });
await Promise.all([0, 1, 2, 3].map(async () => { while (models.length) await sheet(models.shift()); }));
