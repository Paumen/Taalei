import { readAccessor } from '../catalog/tools/glb.mjs';
import { glbOf, report, taggedWith, VARS, wordsOrHelp, workfilesOf } from './report.mjs';

const HELP = `glow.mjs [kit/model ...]

Checks glow against glow in lint/variables.json, read from the workfiles. A
model tagged with glow.tag has parts with the material named glow.name, and a
model without the tag has none. That material gives full light in the colours
of its own texture, and no other material gives light.
Style guide §5.4: the glow runs light to dark over at least glow.minTone of the height of
its band, else a warning.
Whether the right parts glow is not checked. Set the material with
node tools/edit/material/glow.mjs.`;

const { tag, name, minTone } = VARS.glow;
const { rows } = VARS.golden.atlas;

const givesLight = (m) => (m.emissiveFactor ?? []).some((v) => v > 0);
const isStandard = (m) => {
  const { baseColorTexture, baseColorFactor } = m.pbrMetallicRoughness ?? {};
  return m.emissiveTexture !== undefined
    && m.emissiveTexture.index === baseColorTexture?.index
    && String(m.emissiveFactor) === '1,1,1'
    && String(baseColorFactor) === '0,0,0,1'
    && !m.extensions?.KHR_materials_emissive_strength
    && (m.alphaMode ?? 'OPAQUE') === 'OPAQUE';
};

function findingsOf({ json }, hasTag) {
  const out = [];
  const drawn = new Set((json.nodes ?? []).filter((n) => n.mesh !== undefined)
    .flatMap((n) => json.meshes[n.mesh].primitives.map((p) => p.material)));
  const used = (json.materials ?? []).filter((m, i) => drawn.has(i));
  const glow = used.filter((m) => m.name === name);
  if (glow.length && !hasTag) out.push(`glows, but not tagged ${tag}`);
  if (!glow.length && hasTag) out.push(`tagged ${tag}, but nothing glows`);
  if (glow.length > 1) out.push(`${glow.length} ${name} materials, not 1`);
  for (const m of used) {
    if (m.name === name && !isStandard(m)) out.push(`material ${name} differs from the one tools/edit/material/glow.mjs sets`);
    if (m.name !== name && givesLight(m)) out.push(`material ${m.name} gives light, but is not named ${name}`);
  }
  return out;
}

function isFlat(glb) {
  const tones = glb.json.meshes.flatMap((mesh) => mesh.primitives)
    .filter((p) => glb.json.materials?.[p.material]?.name === name)
    .flatMap((p) => {
      const uv = readAccessor(glb, p.attributes.TEXCOORD_0).data;
      return Array.from(readAccessor(glb, p.indices).data, (v) => uv[2 * v + 1]);
    });
  return tones.length > 0 && (tones.reduce((a, b) => Math.max(a, b)) - tones.reduce((a, b) => Math.min(a, b))) * rows < minTone;
}

const tagged = taggedWith(tag);
const models = workfilesOf(wordsOrHelp(HELP));
const findings = models.flatMap((m) => {
  const glb = glbOf(m);
  const found = findingsOf(glb, tagged.has(m.id)).map((text) => ({ level: 'error', id: m.id, text }));
  return isFlat(glb) ? [...found, { level: 'warning', id: m.id, text: 'the glow is one flat tone' }] : found;
});
report(findings, `${models.length} checked`);
