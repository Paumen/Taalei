import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TAGS = join(ROOT, 'catalog', 'data', 'tags.json');
const MANIFEST = join(ROOT, 'catalog', 'data', 'manifest.js');
const VARIANTEN = join(ROOT, 'catalog', 'data', 'asset_variants.json');

const args = process.argv.slice(2);
const offTbd = args.includes('--off-tbd');
const configs = args.filter((pad) => !pad.startsWith('--')).map((pad) => JSON.parse(readFileSync(pad, 'utf8')));

if (offTbd) {
  const file = join(ROOT, 'catalog', 'build', 'tbd.json');
  const tbd = JSON.parse(readFileSync(file, 'utf8'));
  for (const config of configs) {
    const gone = new Set(config.modellen.map((row) => row.bron));
    const keep = (model) => model.kit !== config.map || !gone.has(model.name);
    const before = tbd.models.length;
    tbd.models = tbd.models.filter(keep);
    const removed = before - tbd.models.length;
    const source = tbd.sources.find((row) => row.slug === config.map);
    if (source) {
      source.listed -= removed;
      source.inCatalog += removed;
    }
    for (const name of gone) rmSync(join(ROOT, 'kits', 'tbd', config.map, `${name}.glb`), { force: true });
    console.log(`${config.map}: ${removed} of ${gone.size} models taken off TBD`);
  }
  const left = new Set(tbd.models.map((model) => `${model.kit}/${model.name}`));
  tbd.variants = tbd.variants.map((group) => ({ ...group, members: group.members.filter((id) => left.has(id)) }))
    .filter((group) => group.members.length > 1)
    .map((group) => ({ ...group, main: left.has(group.main) ? group.main : group.members[0] }));
  const groups = new Set(tbd.variants.map((group) => group.id));
  for (const model of tbd.models) if (model.variant && !groups.has(model.variant)) delete model.variant;
  writeFileSync(file, JSON.stringify(tbd, null, 1) + '\n');
  process.exit(0);
}

const tags = JSON.parse(readFileSync(TAGS, 'utf8'));
const opId = new Map(tags.tags.map((tag) => [tag.id, tag]));

for (const config of configs) {
  for (const rij of config.modellen) {
    const model = `${config.kit}/${rij.naam}`;
    const ids = [
      rij.kind,
      ...(rij.materialen ?? []),
      ...(rij.vlaggen ?? []),
      ...(rij.attributen ?? []),
      ...(rij.themas ?? []),
    ];
    for (const id of rij.materialen ?? []) {
      for (let p = opId.get(id)?.parent; p; p = opId.get(p)?.parent) {
        if (rij.materialen.includes(p)) throw new Error(`${model}: ${p} carried with its own subtype ${id}`);
      }
    }
    for (const tag of tags.tags) if (tag.models?.includes(model)) tag.models = tag.models.filter((id) => id !== model);
    for (const id of ids) {
      const tag = opId.get(id);
      if (!tag) throw new Error(`${model}: no tag row for ${id}`);
      tag.models ??= [];
      if (!tag.models.includes(model)) tag.models.push(model);
    }
  }
}

writeFileSync(TAGS, JSON.stringify(tags, null, 1) + '\n');

const varianten = JSON.parse(readFileSync(VARIANTEN, 'utf8'));
const gezien = new Set(varianten.clusters.map((groep) => groep.members.join(' ')));

for (const config of configs) {
  for (const groep of config.varianten ?? []) {
    const leden = groep.leden.map((naam) => `${config.kit}/${naam}`);
    if (gezien.has(leden.join(' '))) continue;
    varianten.clusters.push({
      members: leden,
      main: leden[0],
      type: groep.type ?? 'detail-variant',
    });
  }
}

writeFileSync(VARIANTEN, JSON.stringify(varianten, null, 1) + '\n');

const manifestBron = readFileSync(MANIFEST, 'utf8');
const sluit = manifestBron.lastIndexOf(']');

const rijen = configs
  .filter((config) => !manifestBron.includes(`"slug": "${config.kit}"`))
  .map((config) =>
    JSON.stringify(
      {
        slug: config.kit,
        url: config.url ?? null,
        ...(config.licenseLabel ? { licenseLabel: config.licenseLabel } : {}),
        ...(config.note ? { note: config.note } : {}),
      },
      null,
      1,
    )
      .split('\n')
      .map((regel) => ` ${regel}`)
      .join('\n'),
  );

if (rijen.length) {
  writeFileSync(
    MANIFEST,
    `${manifestBron.slice(0, sluit).replace(/\s*$/, '')},\n${rijen.join(',\n')}\n${manifestBron.slice(sluit)}`,
  );
}
