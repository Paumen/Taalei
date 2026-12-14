import { mkdirSync, writeFileSync, copyFileSync, readdirSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { readGlb, meshSoups, islands, colormap, subsetSoup, mergeSoups, writeSkinnedPart } from './glb.mjs';
import { tracedEyes, tracedBrows } from './traced.mjs';
import { buildPaints, eyeAt } from './paint.mjs';

const HELP = `parts.mjs

Rebuilds the character parts library in kits/parts from the characters in
kits/workfiles, and checks every character is fully covered by its parts.

Held items: an item may carry an empty root node named grip. Placing that node
on a character's handslot.l or handslot.r bone puts the item in the hand, the
handle along the slot's +Y. The item's own origin stays grounded and centred.`;

if (process.argv.includes('--help')) {
  console.log(HELP);
  process.exit(0);
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const WORK = join(ROOT, 'kits/workfiles');
const OUT = join(ROOT, 'kits/parts');

const CHARACTERS = [
  ['kay', 'kay-adventurers/knight'], ['kay', 'kay-adventurers/mage'], ['kay', 'kay-adventurers/barbarian'],
  ['kay', 'kay-adventurers/ranger'], ['kay', 'kay-adventurers/rogue'], ['kay', 'kay-adventurers/rogue-hooded'],
  ['taalei', 'taalei-kit/samurai'], ['taalei', 'taalei-kit/samurai-elder'], ['taalei', 'taalei-kit/guardian'], ['taalei', 'taalei-kit/ninja'],
  ['taalei', 'taalei-kit/ninja-master'], ['taalei', 'taalei-kit/shaman'], ['taalei', 'taalei-kit/shaman-mask'],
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
const SKINNED = [{ id: 'isa-homely/boots', slot: 'feet', rig: 'kay-adventurers/knight', drop: 0.003 }];
const FITS = [
  { id: 'aq-hallow/hat-pirate', slot: 'headwear', bone: 'head', at: [0, 0.57, 0], rot: [-12, 0, 0] },
  { id: 'aq-hallow/hat-top', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [-22, 0, 0] },
  { id: 'aq-hallow/hat-wizard', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [-22, 0, 0] },
  { id: 'kay-mixed/mining-helmet', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [-22, 0, 0] },
  { id: 'kay-skeleton-1/helmet-horned', slot: 'headwear', bone: 'head', at: [0, 0.49, 0], rot: [-24, 0, 0] },
  { id: 'lpa-west/hat-a', slot: 'headwear', bone: 'head', at: [0, 0.545, 0], rot: [0, 90, -22] },
  { id: 'lpa-west/hat-b', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [0, 90, -22] },
  { id: 'lpa-west/hat-c', slot: 'headwear', bone: 'head', at: [0, 0.56, 0], rot: [0, 90, -22] },
  { id: 'm3-base/snapback-cap', slot: 'headwear', bone: 'head', at: [0, 0.572, 0.048], rot: [-22, 0, 0] },
  { id: 'quat-rpg/crown', slot: 'headwear', bone: 'head', at: [0, 0.575, 0], rot: [-22, 0, 0] },
  { id: 'quat-rpg/crown-2', slot: 'headwear', bone: 'head', at: [0, 0.565, 0], rot: [-22, 0, 0] },
  { id: 'taalei-kit/graduation-cap', slot: 'headwear', bone: 'head', at: [0, 0.59, 0], rot: [-22, 0, 0] },
  { id: 'western/cowboy-hat', slot: 'headwear', bone: 'head', at: [0, 0.594, 0], rot: [-22, 0, 0] },
  { id: 'm3-base/compass-pouch', slot: 'waist', bone: 'hips', at: [0.035, 0.12, -0.119], rot: [0, 165, 0] },
  { id: 'm3-base/pouch-01', slot: 'waist', bone: 'hips', at: [-0.034, 0.18, -0.094], rot: [90, -160, 0] },
  { id: 'm3-base/pouch-02', slot: 'waist', bone: 'hips', at: [0, 0.18, -0.095], rot: [90, 180, 0] },
  { id: 'quat-props/pouch-large', slot: 'waist', bone: 'hips', at: [0.08, 0.12, -0.098], rot: [-9.2, 139.4, 7.8] },
  { id: 'quat-rpg/bag', slot: 'waist', bone: 'hips', at: [-0.105, 0.15, -0.1], rot: [0, -140, 0] },
  { id: 'quat-rpg/backpack', slot: 'back', bone: 'chest', at: [0, 0.18, -0.12], rot: [0, 180, 0] },
  { id: 'quat-survival/backpack', slot: 'back', bone: 'chest', at: [0, 0.13, -0.151], rot: [-10, 180, 0] },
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
  if (/Helmet|Hat|Hood|Headband|Headdress|Mask|Visor/.test(name)) return 'headwear';
  if (/Cape|Cloak|Quiver/.test(name)) return 'back';
  if (/Sash/.test(name)) return 'waist';
  if (/Weapon/.test(name)) return 'weapon';
  return 'extra';
};

function headSlot(isl, face, skin) {
  const cx = (isl.min[0] + isl.max[0]) / 2;
  const h = isl.max[1] - isl.min[1];
  if (isl === face) return 'face';
  if (Math.abs(cx) > 0.11 && isl.max[2] < 0.06 && h < 0.13) return 'ears';
  if (isl.min[2] > 0.07 && h < 0.1) {
    if (Math.abs(cx) < 0.012 && isl.min[1] > 0.4 && skin) return 'nose';
    if (isl.min[1] >= 0.49 && isl.max[1] <= 0.57 && h >= 0.025 && Math.abs(cx) >= 0.02) return 'brows';
    if (isl.min[1] >= 0.46 && isl.max[1] <= 0.53 && Math.abs(cx) >= 0.03) return 'eyes';
    if (isl.max[1] <= 0.47) return 'lower-face';
  }
  return 'hair';
}

function splitHead(soup) {
  const isl = islands(soup);
  const tall = isl.filter((i) => i.max[1] - i.min[1] > 0.2);
  const face = tall.find((i) => isSkin(islandColor(soup, i))) ?? isl[0];
  const groups = {};
  for (const i of isl) (groups[headSlot(i, face, isSkin(islandColor(soup, i)))] ??= []).push(...i.tris);
  return groups;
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

const catalogWearables = new Map();
for (const kit of WEARABLE_KITS) {
  for (const f of readdirSync(join(WORK, kit)).filter((x) => x.endsWith('.glb'))) {
    const g = readGlb(join(WORK, kit, f));
    const soups = meshSoups(g);
    if (soups.length !== 1 || meshKind(soups[0].name) !== 'wearable') continue;
    const s = soups[0];
    const onBone = s.parent >= 0 && /^(head|chest|spine|hips|hand\.[lr]|handslot\.[lr])$/.test(g.json.nodes[s.parent].name);
    if (s.skin == null && !onBone) continue;
    const entry = { id: `${kit}/${f.replace(/\.glb$/, '')}`, mesh: s.name, slot: wearableSlot(s.name), attach: s.skin != null ? 'skin' : `bone ${g.json.nodes[s.parent].name}`, users: [] };
    if (s.skin != null) catalogWearables.set(fullHash(s), entry);
    else catalogWearables.set(`${kit}/${f}`, entry);
  }
}

if (existsSync(OUT)) for (const f of readdirSync(OUT)) if (f.endsWith('.glb') || f === 'parts.json') rmSync(join(OUT, f));
mkdirSync(join(OUT, 'Textures'), { recursive: true });
copyFileSync(join(ROOT, 'kits/colormap.png'), join(OUT, 'Textures/colormap.png'));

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
      const hit = catalogWearables.get(fullHash(soup));
      if (hit) { hit.users.push(user); placed += soup.pos.length / 9; continue; }
      unmatched.push(`${user}:${soup.name}`);
      (bySlot[wearableSlot(soup.name)] ??= []).push(soup);
      continue;
    }
    if (kind === 'arms' || kind === 'legs') { (bySlot[kind] ??= []).push(soup); continue; }
    const groups = kind === 'head' ? splitHead(soup) : splitBody(soup);
    for (const [slot, tris] of Object.entries(groups)) (bySlot[slot] ??= []).push(subsetSoup(soup, tris.sort((a, b) => a - b)));
  }
  for (const [slot, list] of Object.entries(bySlot)) {
    const soup = mergeSoups(list);
    placed += soup.pos.length / 9;
    const shapeKey = `${slot}:${geoHash(soup)}`;
    const key = `${slot}:${fullHash(soup)}`;
    if (parts.has(key)) { parts.get(key).users.push(user); continue; }
    if (mergedKeys.has(key)) { merged.push([mergedKeys.get(key), user]); continue; }
    if (MERGE[`${slot}-${user}`]) { mergedKeys.set(key, NAMES[MERGE[`${slot}-${user}`]]); merged.push([mergedKeys.get(key), user]); continue; }
    const id = NAMES[`${slot}-${user}`];
    if (!id) throw new Error(`no name for ${slot}-${user} in tools/chars/names.json`);
    writeSkinnedPart(join(OUT, `${id}.glb`), glb, soup, id, { taalei: { part: slot, from: path } });
    built.set(id, { glb, soup });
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
  parts.set(`plain:${plain.id}`, { id: plain.id, slot, style: 'plain', from: plain.from, users: [], tris: soup.pos.length / 9, colours: colours(soup), recolourOf: [...parts.values()].find((p) => p.id === plain.from).recolourOf ?? plain.from });
}


for (const { id, slot, rig, drop } of SKINNED) {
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
  const part = `${slot}-${id.split('/')[1]}`;
  const pos = soup.pos.map((v, i) => (i % 3 === 1 ? v - drop : v));
  const skinned = { ...soup, pos, skin: legs[0].skin, joints, weights };
  writeSkinnedPart(join(OUT, `${part}.glb`), src, skinned, part, { taalei: { part: slot, from: id } });
  parts.set(`skinned:${part}`, { id: part, slot, style: 'catalogue', from: id, users: [], tris: n / 3, colours: colours(skinned) });
}

const eyesOf = (face) => {
  const user = face === PLAIN_PRESET.face ? null : parts.get([...parts.keys()].find((k) => parts.get(k).id === face)).users[0];
  const eyes = user && [...parts.values()].find((p) => p.slot === 'eyes' && p.users.includes(user));
  return built.get(eyes ? eyes.id : PLAIN_PRESET.eyes).soup;
};
const faces = new Map([...built].filter(([id]) => id.startsWith('face-')).map(([id, f]) => [id, { ...f, eyes: eyesOf(id) }]));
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

const SLOT_ORDER = ['face', 'hair', 'eyes', 'brows', 'nose', 'ears', 'lower-face', 'paint', 'liner', 'headwear', 'torso', 'chest', 'waist', 'arms', 'legs', 'feet', 'back', 'weapon', 'extra'];
const list = [...parts.values()].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot) || a.id.localeCompare(b.id));
const fitted = FITS.map(({ id, slot, bone, at, rot }) => ({ id, slot, attach: `bone ${bone}`, fit: { bone, at, ...(rot ? { rot } : {}) }, users: [] }));
const wearables = [...catalogWearables.values(), ...fitted].sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot) || a.id.localeCompare(b.id));
writeFileSync(join(OUT, 'parts.json'), JSON.stringify({ rig: 'KayKit Rig_Medium', scale: 0.303, slots: SLOT_ORDER, presets: { plain: PLAIN_PRESET }, parts: list, wearables }, null, 2) + '\n');

const count = {};
for (const p of list) count[p.slot] = (count[p.slot] ?? 0) + 1;
console.log(`${list.length} parts written to kits/parts:`, Object.entries(count).map(([k, v]) => `${k} ${v}`).join(', '));
console.log(`${wearables.length} catalogue wearables referenced`);
console.log(`${paints.entries.length} face paint parts, each fitted to ${paints.shapes} face shapes`);
if (unmatched.length) console.log('worn pieces with no catalogue file, written as parts:', unmatched.join(', '));
if (mismatch.length) { console.log('triangle check failed:', mismatch.join('; ')); process.exitCode = 1; } else console.log('triangle check: every character fully covered by its parts and wearables');
