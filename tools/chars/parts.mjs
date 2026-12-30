import { mkdirSync, writeFileSync, copyFileSync, readdirSync, rmSync, renameSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readGlb, meshSoups, islands, colormap, subsetSoup, mergeSoups, writeSkinnedPart } from './glb.mjs';
import { tracedEyes, tracedBrows } from './traced.mjs';
import { buildPaints, eyeAt } from './paint.mjs';

const HELP = `parts.mjs

Rebuilds the character parts library in kits/parts from the characters in
kits/workfiles, and checks every character is fully covered by its parts. The
old library stays in place until the new one is complete and passes that check.

A worn piece counts as a catalogue wearable when every triangle of the wearable
is in it: the loose copy may lack faces hidden on the character.

Held items: an item may carry an empty root node named grip. Placing that node
on a character's handslot.l or handslot.r bone puts the item in the hand, the
handle along the slot's +Y. The item's own origin stays grounded and centred.`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const WORK = join(ROOT, 'kits/workfiles');
const LIBRARY = join(ROOT, 'kits/parts');
const OUT = join(ROOT, 'kits/.parts-new');
const WORN_SHARE = 0.8;

const CHARACTERS = [
  ['kay', 'kay-adventurers/knight'], ['kay', 'kay-adventurers/mage'], ['kay', 'kay-adventurers/barbarian'],
  ['kay', 'kay-adventurers/ranger'], ['kay', 'kay-adventurers/rogue'], ['kay', 'kay-adventurers/rogue-hooded'],
  ['taalei', 'taalei-kit/samurai'], ['taalei', 'taalei-kit/samurai-elder'], ['taalei', 'taalei-kit/guardian'], ['taalei', 'taalei-kit/ninja'],
  ['taalei', 'taalei-kit/ninja-master'], ['taalei', 'taalei-kit/shaman'], ['taalei', 'taalei-kit/shaman-mask'],
  ['taalei', 'taalei-kit/cook'], ['taalei', 'taalei-kit/cook-pastry'], ['taalei', 'taalei-kit/cook-grill'],
];
const WEARABLE_KITS = ['kay-adventurers', 'kay-skeleton', 'taalei-kit'];
const PLAIN = [
  { id: 'torso-hood-brown-belt', from: 'torso-hood-navy', moves: [['slate', 'taupe'], ['sienna', 'bark']] },
  { id: 'arms-sleeves-taupe', from: 'arms-sleeves-navy-cuff', moves: [['slate', 'taupe'], ['nickel', 'taupe-dark']] },
  { id: 'legs-boots-umber', from: 'legs-boots-dark', moves: [['bark', 'taupe-dark', 0.095]] },
];
const PLAIN_PRESET = { face: 'face-round', eyes: 'eyes-oval', brows: 'brows-arched-auburn', nose: 'nose-button', ears: 'ears-round', torso: 'torso-hood-brown-belt', arms: 'arms-sleeves-taupe', legs: 'legs-boots-umber' };
const { merge: MERGE, names: NAMES } = JSON.parse(readFileSync(new URL('./names.json', import.meta.url), 'utf8'));
const merged = [];
const mergedKeys = new Map();
const BOOTS = { id: 'isa-homely/boots', rig: 'kay-adventurers/rogue', legs: 'legs-boots-umber', part: 'legs-boots-cuffed', drop: 0.003 };
const FITS = [
  { id: 'aq-hallow/hat-pirate', slot: 'headwear', bone: 'head', at: [0, 0.57, 0], rot: [-12, 0, 0] },
  { id: 'aq-hallow/hat-top', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [-22, 0, 0] },
  { id: 'aq-hallow/hat-wizard', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [-22, 0, 0] },
  { id: 'kay-mixed/mining-helmet', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [-22, 0, 0] },
  { id: 'kay-skeleton-1/helmet-horned', slot: 'headwear', bone: 'head', at: [0, 0.49, 0], rot: [-24, 0, 0] },
  { id: 'lpa-west/hat-cowboy', slot: 'headwear', bone: 'head', at: [0, 0.545, 0], rot: [0, 90, -22] },
  { id: 'lpa-west/hat-low', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [0, 90, -22] },
  { id: 'lpa-west/hat-top', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [0, 90, -22] },
  { id: 'm3-base/snapback-cap', slot: 'headwear', bone: 'head', at: [0, 0.572, 0.048], rot: [-22, 0, 0] },
  { id: 'quat-rpg/crown-1', slot: 'headwear', bone: 'head', at: [0, 0.575, 0], rot: [-22, 0, 0] },
  { id: 'quat-rpg/crown-2', slot: 'headwear', bone: 'head', at: [0, 0.565, 0], rot: [-22, 0, 0] },
  { id: 'taalei-kit/graduation-cap', slot: 'headwear', bone: 'head', at: [0, 0.59, 0], rot: [-22, 0, 0] },
  { id: 'western/cowboy-hat', slot: 'headwear', bone: 'head', at: [0, 0.594, 0], rot: [-22, 0, 0] },
  { id: 'm3-base/compass-pouch', slot: 'gear', bone: 'hips', at: [0.035, 0.12, -0.119], rot: [0, 165, 0] },
  { id: 'm3-base/pouch-1', slot: 'gear', bone: 'hips', at: [-0.034, 0.18, -0.094], rot: [90, -160, 0] },
  { id: 'm3-base/pouch-2', slot: 'gear', bone: 'hips', at: [0, 0.18, -0.095], rot: [90, 180, 0] },
  { id: 'quat-props/pouch-large', slot: 'gear', bone: 'hips', at: [0.08, 0.12, -0.098], rot: [-9.2, 139.4, 7.8] },
  { id: 'quat-rpg/bag', slot: 'gear', bone: 'hips', at: [-0.105, 0.15, -0.1], rot: [0, -140, 0] },
  { id: 'quat-rpg/backpack', slot: 'gear', bone: 'chest', at: [0, 0.18, -0.12], rot: [0, 180, 0] },
  { id: 'quat-survival/backpack', slot: 'gear', bone: 'chest', at: [0, 0.13, -0.151], rot: [-10, 180, 0] },
];
const BANDS = JSON.parse(readFileSync(join(ROOT, 'lint/materials.json'), 'utf8')).bands;

const color = colormap(join(ROOT, 'kits/colormap.png'));
const hex = (rgb) => '#' + rgb.map((x) => x.toString(16).padStart(2, '0')).join('');
const isSkin = ([r, g, b]) => r > 195 && g > 165 && g < 200 && b > 115 && b < 150 && r - b > 60;
const islandColor = (soup, isl) => color(soup.uv[isl.tris[0] * 6], soup.uv[isl.tris[0] * 6 + 1]);

const meshKind = (name) => {
  const tail = name.split('_').slice(1).join('_');
  if (/^Arm(Left|Right)$/.test(tail)) return 'arms';
  if (/^Leg(Left|Right)$/.test(tail)) return 'legs';
  if (tail === 'Body') return 'body';
  if (tail === 'Head') return 'head';
  return 'wearable';
};

const wearableSlot = (mesh) => {
  const name = mesh.split('_').slice(1).join('_');
  if (/Mask$|Visor/.test(name)) return 'lower-face';
  if (/Helmet|Hat|Hood|Headband|Headdress/.test(name)) return 'headwear';
  if (/Cape|Cloak/.test(name)) return 'back';
  if (/Sash/.test(name)) return 'waist';
  return 'gear';
};

function headSlot(isl, skin) {
  const cx = (isl.min[0] + isl.max[0]) / 2;
  const h = isl.max[1] - isl.min[1];
  if (Math.abs(cx) > 0.11 && isl.max[2] < 0.06 && h < 0.13) return 'ears';
  if (isl.min[2] > 0.07 && h < 0.1) {
    if (Math.abs(cx) < 0.012 && isl.min[1] > 0.4 && skin) return 'nose';
    if (isl.min[1] >= 0.49 && isl.max[1] <= 0.57 && h >= 0.025 && Math.abs(cx) >= 0.02) return 'brows';
    if (isl.min[1] >= 0.46 && isl.max[1] <= 0.53 && Math.abs(cx) >= 0.03) return 'eyes';
    if (isl.max[1] <= 0.47) return 'lower-face';
  }
  if (isl.max[1] <= 0.51 && isl.max[2] > 0.1) return 'lower-face';
  return 'hair';
}

const faceIsland = (soup, isl) => isl.filter((i) => i.max[1] - i.min[1] > 0.2).find((i) => isSkin(islandColor(soup, i))) ?? isl[0];
const centroidKey = (soup, t) => [0, 1, 2].map((a) => Math.round((soup.pos[t * 9 + a] + soup.pos[t * 9 + 3 + a] + soup.pos[t * 9 + 6 + a]) / 3 * 1e4)).join(',');
const isSkinTri = (soup, t) => isSkin(color(soup.uv[t * 6], soup.uv[t * 6 + 1]));

function splitHead(soup, cover) {
  const isl = islands(soup);
  const face = faceIsland(soup, isl);
  const groups = {};
  for (const i of isl) if (i !== face) (groups[headSlot(i, isSkin(islandColor(soup, i)))] ??= []).push(...i.tris);
  const covered = face.tris.filter((t) => cover.has(centroidKey(soup, t)));
  const bare = face.tris.filter((t) => !cover.has(centroidKey(soup, t)));
  if (bare.length < face.tris.length / 4) { (groups.hair ??= []).push(...face.tris); return groups; }
  groups.face = bare;
  for (const i of islands(subsetSoup(soup, covered))) (groups[i.max[1] <= 0.47 ? 'lower-face' : 'hair'] ??= []).push(...i.tris.map((k) => covered[k]));
  return groups;
}

function capHoles(soup) {
  const n = soup.pos.length / 3;
  const P = (i) => [soup.pos[3 * i], soup.pos[3 * i + 1], soup.pos[3 * i + 2]];
  const key = (i) => P(i).map((x) => Math.round(x * 1e4)).join(',');
  const edges = new Map();
  for (let t = 0; t < n / 3; t++) for (let k = 0; k < 3; k++) {
    const a = 3 * t + k, b = 3 * t + (k + 1) % 3, ka = key(a), kb = key(b);
    if (edges.has(`${kb}|${ka}`)) edges.delete(`${kb}|${ka}`); else edges.set(`${ka}|${kb}`, { a, ka, kb });
  }
  const next = new Map([...edges.values()].map((e) => [e.ka, e]));
  const C = [0, 1, 2].map((a) => soup.pos.filter((_, i) => i % 3 === a).reduce((s, x) => s + x, 0) / n);
  const sub = (p, q) => p.map((x, i) => x - q[i]);
  const len = (p) => Math.hypot(...p);
  const onSphere = (p, r) => { const d = sub(p, C); return C.map((c, i) => c + d[i] / len(d) * r); };
  const add = { pos: [], nrm: [], uv: [], joints: [], weights: [] };
  const N = (i) => [soup.nrm[3 * i], soup.nrm[3 * i + 1], soup.nrm[3 * i + 2]];
  const vert = (p, from, w) => {
    const d = sub(p, C), m = d.map((x, k) => x / len(d) * (1 - w) + N(from)[k] * w);
    add.pos.push(...p); add.nrm.push(...m.map((x) => x / len(m)));
    add.uv.push(...soup.uv.subarray(2 * from, 2 * from + 2));
    add.joints.push(...soup.joints.subarray(4 * from, 4 * from + 4)); add.weights.push(...soup.weights.subarray(4 * from, 4 * from + 4));
  };
  const seen = new Set();
  for (const e of edges.values()) {
    if (seen.has(e.ka)) continue;
    const loop = [];
    for (let c = e; c && !seen.has(c.ka); c = next.get(c.kb)) { seen.add(c.ka); loop.push(c.a); }
    const mid = [0, 1, 2].map((a) => loop.reduce((s, i) => s + P(i)[a], 0) / loop.length);
    const R = loop.reduce((s, i) => s + len(sub(P(i), C)), 0) / loop.length;
    const apex = onSphere(mid, R);
    const ring = loop.map((i) => { const p = P(i), q = p.map((x, k) => (x + apex[k]) / 2); return onSphere(q, (len(sub(p, C)) + R) / 2); });
    loop.forEach((a, k) => {
      const k2 = (k + 1) % loop.length, b = loop[k2];
      vert(P(b), b, 1); vert(P(a), a, 1); vert(ring[k], a, 0.5);
      vert(P(b), b, 1); vert(ring[k], a, 0.5); vert(ring[k2], b, 0.5);
      vert(ring[k2], b, 0.5); vert(ring[k], a, 0.5); vert(apex, a, 0);
    });
  }
  const cat = (arr, extra) => Float64Array.from([...arr, ...extra]);
  return { ...soup, pos: cat(soup.pos, add.pos), nrm: cat(soup.nrm, add.nrm), uv: cat(soup.uv, add.uv), joints: cat(soup.joints, add.joints), weights: cat(soup.weights, add.weights) };
}

function splitBody(soup) {
  const isl = islands(soup);
  const groups = { torso: [...isl[0].tris] };
  for (const i of isl.slice(1)) {
    const cy = (i.min[1] + i.max[1]) / 2;
    (groups[cy < 0.22 ? 'waist' : 'chest'] ??= []).push(...i.tris);
  }
  return groups;
}

const geoHash = (soup) => {
  const keys = [];
  for (let i = 0; i < soup.pos.length; i += 3) keys.push(`${Math.round(soup.pos[i] * 1e4)},${Math.round(soup.pos[i + 1] * 1e4)},${Math.round(soup.pos[i + 2] * 1e4)}`);
  return createHash('md5').update(keys.sort().join(';')).digest('hex');
};
const fullHash = (soup) => createHash('md5').update(Buffer.from(new Float32Array(soup.pos).buffer)).update(Buffer.from(new Float32Array(soup.uv ?? []).buffer)).digest('hex');

function colours(soup) {
  const seen = new Map();
  for (let t = 0; t < soup.pos.length / 9; t++) {
    const h = hex(color(soup.uv[t * 6], soup.uv[t * 6 + 1]));
    seen.set(h, (seen.get(h) ?? 0) + 1);
  }
  return [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([h]) => h);
}

const triKeys = (soup) => {
  const keys = new Set();
  for (let t = 0; t < soup.pos.length / 9; t++) {
    const corners = [0, 1, 2].map((k) => [...soup.pos.subarray(t * 9 + k * 3, t * 9 + k * 3 + 3), ...(soup.uv?.subarray(t * 6 + k * 2, t * 6 + k * 2 + 2) ?? [])].map((x) => Math.round(x * 1e4)).join(','));
    const first = corners.indexOf([...corners].sort()[0]);
    keys.add([0, 1, 2].map((k) => corners[(first + k) % 3]).join('|'));
  }
  return keys;
};
function wornAs(soup) {
  const worn = triKeys(soup);
  return [...catalogWearables.values()].filter((w) => w.keys && w.keys.size >= worn.size * WORN_SHARE && [...w.keys].every((k) => worn.has(k)))
    .sort((a, b) => b.keys.size - a.keys.size)[0]?.entry;
}

const catalogWearables = new Map();
for (const kit of WEARABLE_KITS) {
  for (const f of readdirSync(join(WORK, kit)).filter((x) => x.endsWith('.glb'))) {
    const g = readGlb(join(WORK, kit, f));
    const soups = meshSoups(g);
    if (soups.length !== 1 || meshKind(soups[0].name) !== 'wearable') continue;
    const s = soups[0];
    if (s.skin != null && !g.json.skins[s.skin].joints.some((j) => g.json.nodes[j].name === 'handslot.r')) continue;
    const onBone = s.parent >= 0 && /^(head|chest|spine|hips|hand\.[lr]|handslot\.[lr])$/.test(g.json.nodes[s.parent].name);
    if (s.skin == null && !onBone) continue;
    const entry = { id: `${kit}/${f.replace(/\.glb$/, '')}`, mesh: s.name, slot: wearableSlot(s.name), attach: s.skin != null ? 'skin' : `bone ${g.json.nodes[s.parent].name}`, users: [] };
    catalogWearables.set(s.skin != null ? fullHash(s) : entry.id, { entry, keys: s.skin != null ? triKeys(s) : null });
  }
}

process.on('exit', () => rmSync(OUT, { recursive: true, force: true }));
rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, 'Textures'), { recursive: true });
copyFileSync(join(ROOT, 'kits/colormap.png'), join(OUT, 'Textures/colormap.png'));

const cover = new Set();
for (const [, path] of CHARACTERS) for (const soup of meshSoups(readGlb(join(WORK, `${path}.glb`)))) {
  if (meshKind(soup.name) !== 'head') continue;
  for (const t of faceIsland(soup, islands(soup)).tris) if (!isSkinTri(soup, t)) cover.add(centroidKey(soup, t));
}

const parts = new Map();
const built = new Map();
const shapes = new Map();
const mismatch = [];
const unmatched = [];
for (const [style, path] of CHARACTERS) {
  const user = path.split('/')[1];
  const glb = readGlb(join(WORK, `${path}.glb`));
  const bySlot = {};
  let original = 0;
  let placed = 0;
  for (const soup of meshSoups(glb)) {
    original += soup.pos.length / 9;
    const kind = meshKind(soup.name);
    if (kind === 'wearable') {
      const hit = wornAs(soup);
      if (hit) { hit.users.push(user); placed += soup.pos.length / 9; continue; }
      unmatched.push(`${user}:${soup.name}`);
      (bySlot[wearableSlot(soup.name)] ??= []).push(soup);
      continue;
    }
    if (kind === 'arms' || kind === 'legs') { (bySlot[kind] ??= []).push(soup); continue; }
    const groups = kind === 'head' ? splitHead(soup, cover) : splitBody(soup);
    for (const [slot, tris] of Object.entries(groups)) (bySlot[slot] ??= []).push(subsetSoup(soup, tris.sort((a, b) => a - b)));
  }
  for (const [slot, list] of Object.entries(bySlot)) {
    const open = mergeSoups(list);
    let soup = open;
    placed += open.pos.length / 9;
    if (slot === 'face') soup = capHoles(open);
    const shapeKey = `${slot}:${geoHash(soup)}`;
    const key = `${slot}:${fullHash(soup)}`;
    if (parts.has(key)) { parts.get(key).users.push(user); continue; }
    if (mergedKeys.has(key)) { merged.push([mergedKeys.get(key), user]); continue; }
    if (MERGE[`${slot}-${user}`]) { mergedKeys.set(key, NAMES[MERGE[`${slot}-${user}`]]); merged.push([mergedKeys.get(key), user]); continue; }
    const id = NAMES[`${slot}-${user}`];
    if (!id) throw new Error(`no name for ${slot}-${user} in tools/chars/names.json`);
    writeSkinnedPart(join(OUT, `${id}.glb`), glb, soup, id, { taalei: { part: slot, from: path } });
    built.set(id, { glb, soup, open });
    const entry = { id, slot, style, from: path, users: [user], tris: soup.pos.length / 9, colours: colours(soup) };
    if (shapes.has(shapeKey)) entry.recolourOf = shapes.get(shapeKey);
    else shapes.set(shapeKey, id);
    parts.set(key, entry);
  }
  if (placed !== original) mismatch.push(`${user}: ${placed} of ${original} triangles placed`);
}

for (const [id, user] of merged) [...parts.values()].find((p) => p.id === id).users.push(user);

function moveBands(soup, moves) {
  const uv = Float64Array.from(soup.uv);
  for (let t = 0; t < uv.length / 6; t++) {
    const y = (soup.pos[t * 9 + 1] + soup.pos[t * 9 + 4] + soup.pos[t * 9 + 7]) / 3;
    const cell = [Math.floor(uv[t * 6] * 16), Math.floor(uv[t * 6 + 1] * 4)].join(',');
    const move = moves.find(([from, , above]) => BANDS[from] === cell && (above == null || y > above));
    if (!move) continue;
    const [fu, fv] = BANDS[move[0]].split(',').map(Number);
    const [tu, tv] = BANDS[move[1]].split(',').map(Number);
    for (let k = 0; k < 3; k++) { uv[t * 6 + k * 2] += (tu - fu) / 16; uv[t * 6 + k * 2 + 1] += (tv - fv) / 4; }
  }
  return { ...soup, uv };
}

for (const plain of PLAIN) {
  const source = built.get(plain.from);
  const soup = moveBands(source.soup, plain.moves);
  const slot = plain.id.split('-')[0];
  writeSkinnedPart(join(OUT, `${plain.id}.glb`), source.glb, soup, plain.id, { taalei: { part: slot, from: plain.from, plain: true } });
  built.set(plain.id, { glb: source.glb, soup });
  parts.set(`plain:${plain.id}`, { id: plain.id, slot, style: 'plain', from: plain.from, users: [], tris: soup.pos.length / 9, colours: colours(soup), recolourOf: [...parts.values()].find((p) => p.id === plain.from).recolourOf ?? plain.from });
}


{
  const { id, rig, legs: base, part, drop } = BOOTS;
  const src = readGlb(join(WORK, `${rig}.glb`));
  const legs = meshSoups(src).filter((s) => meshKind(s.name) === 'legs');
  const names = src.json.skins[legs[0].skin].joints.map((j) => src.json.nodes[j].name);
  const below = (l, u) => /^(lowerleg|foot|toes)\./.test(names[l.joints[4 * u + l.weights.subarray(4 * u, 4 * u + 4).indexOf(Math.max(...l.weights.subarray(4 * u, 4 * u + 4)))]]);
  const soup = meshSoups(readGlb(join(WORK, `${id}.glb`)))[0];
  const n = soup.pos.length / 3;
  const joints = new Float64Array(n * 4), weights = new Float64Array(n * 4);
  for (let v = 0; v < n; v++) {
    let best = Infinity;
    for (const l of legs) for (let u = 0; u < l.pos.length / 3; u++) {
      if (Math.sign(l.pos[3 * u]) !== Math.sign(soup.pos[3 * v]) || !below(l, u)) continue;
      const d = (l.pos[3 * u] - soup.pos[3 * v]) ** 2 + (l.pos[3 * u + 1] - soup.pos[3 * v + 1]) ** 2 + (l.pos[3 * u + 2] - soup.pos[3 * v + 2]) ** 2;
      if (d < best) { best = d; joints.set(l.joints.subarray(4 * u, 4 * u + 4), 4 * v); weights.set(l.weights.subarray(4 * u, 4 * u + 4), 4 * v); }
    }
  }
  const pos = soup.pos.map((v, i) => (i % 3 === 1 ? v - drop : v));
  const top = Math.max(...pos.filter((_, i) => i % 3 === 1));
  const trousers = built.get(base);
  const keep = [];
  for (let t = 0; t < trousers.soup.pos.length / 9; t++) if (Math.max(...[1, 4, 7].map((k) => trousers.soup.pos[t * 9 + k])) > top) keep.push(t);
  const merged = mergeSoups([subsetSoup(trousers.soup, keep), { ...trousers.soup, pos, nrm: soup.nrm, uv: soup.uv, joints, weights }]);
  writeSkinnedPart(join(OUT, `${part}.glb`), trousers.glb, merged, part, { taalei: { part: 'legs', from: `${base} + ${id}` } });
  parts.set(`skinned:${part}`, { id: part, slot: 'legs', style: 'plain', from: `${base} + ${id}`, users: [], tris: merged.pos.length / 9, colours: colours(merged), recolourOf: base });
}

const eyesOf = (face) => {
  const user = face === PLAIN_PRESET.face ? null : parts.get([...parts.keys()].find((k) => parts.get(k).id === face)).users[0];
  const eyes = user && [...parts.values()].find((p) => p.slot === 'eyes' && p.users.includes(user));
  return built.get(eyes ? eyes.id : PLAIN_PRESET.eyes).soup;
};
const faces = new Map([...built].filter(([id]) => id.startsWith('face-')).map(([id, f]) => [id, { ...f, soup: f.open, eyes: eyesOf(id) }]));
{
  const eyes = built.get('eyes-oval');
  const src = join(ROOT, 'tools/chars/src/eye-traced.glb');
  for (const [id, slot, make] of [['eyes-traced', 'eyes', tracedEyes], ['brows-traced', 'brows', tracedBrows]]) {
    const fits = {}, made = [];
    let tris = 0, cols = [];
    for (const [face, { soup: faceSoup, eyes: own }] of faces) {
      const soup = make(src, faceSoup, eyes.soup, eyeAt(own), { face: faces.get(PLAIN_PRESET.face).soup, eye: eyeAt(faces.get(PLAIN_PRESET.face).eyes) });
      const same = made.find((m) => m.soup.pos.length === soup.pos.length && m.soup.pos.every((v, i) => v === soup.pos[i]));
      if (same) { fits[face] = same.name; continue; }
      const name = face === PLAIN_PRESET.face ? id : `${id}.${face}`;
      writeSkinnedPart(join(OUT, `${name}.glb`), eyes.glb, soup, name, { taalei: { part: slot, from: 'tools/chars/src/eye-traced.glb', face } });
      made.push({ name, soup });
      fits[face] = name;
      if (face === PLAIN_PRESET.face) { tris = soup.pos.length / 9; cols = colours(soup); }
    }
    parts.set(`made:${id}`, { id, slot, style: 'plain', from: 'tools/chars/src/eye-traced.glb', users: [], tris, colours: cols, fits });
  }
}
const paints = buildPaints(faces, PLAIN_PRESET.face, OUT);
for (const p of paints.entries) parts.set(`paint:${p.id}`, p);

const SLOT_ORDER = ['face', 'hair', 'eyes', 'brows', 'nose', 'ears', 'lower-face', 'paint', 'liner', 'headwear', 'torso', 'chest', 'waist', 'arms', 'legs', 'back', 'gear'];
const list = [...parts.values()].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot) || a.id.localeCompare(b.id));
const fitted = FITS.map(({ id, slot, bone, at, rot }) => ({ id, slot, attach: `bone ${bone}`, fit: { bone, at, ...(rot ? { rot } : {}) }, users: [] }));
const wearables = [...[...catalogWearables.values()].map((w) => w.entry), ...fitted].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot) || a.id.localeCompare(b.id));
writeFileSync(join(OUT, 'parts.json'), JSON.stringify({ rig: 'KayKit Rig_Medium', scale: 0.303, slots: SLOT_ORDER, presets: { plain: PLAIN_PRESET }, parts: list, wearables }, null, 2) + '\n');

if (mismatch.length) throw new Error(`triangle check failed, kits/parts left as it was: ${mismatch.join('; ')}`);
rmSync(LIBRARY, { recursive: true, force: true });
renameSync(OUT, LIBRARY);

const count = {};
for (const p of list) count[p.slot] = (count[p.slot] ?? 0) + 1;
console.log(`${list.length} parts written to kits/parts:`, Object.entries(count).map(([k, v]) => `${k} ${v}`).join(', '));
console.log(`${wearables.length} catalogue wearables referenced`);
console.log(`${paints.entries.length} face paint parts, each fitted to ${paints.shapes} face shapes`);
if (unmatched.length) console.log('worn pieces with no catalogue file, written as parts:', unmatched.join(', '));
console.log('triangle check: every character fully covered by its parts and wearables');
