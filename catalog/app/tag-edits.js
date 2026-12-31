import { makeChipStrip, layoutChips, syncChips, chipName, shortChipName } from './chiprij.js?v=0d8903d221';
import { kindParent } from './shared.js?v=fb26cf81a6';
import { keyOf } from './feedback.mjs?v=7333a0179f';
import { put, valuesOf } from './feedback-store.js?v=d48d6d9050';
import { kindIcon } from './kind-icons.js?v=dd812f6e8f';

const expanded = new Set();

const isKindId = (id, tagsById) => tagsById?.get(id)?.type === 'kind';

const bases = new WeakMap();
const baseIds = (model) => {
  if (!bases.has(model)) {
    bases.set(model, [
      ...(model.tags ?? []),
      ...(model.kind ? [model.kind] : []),
    ]);
  }
  return bases.get(model);
};

function effectiveTags(model) {
  const tags = new Set(baseIds(model));
  for (const [tagId, edit] of valuesOf('tag', model.id)) {
    if (edit === 'add') tags.add(tagId);
    else tags.delete(tagId);
  }
  return [...tags];
}

export const effectiveKind = (model, tagsById) =>
  effectiveTags(model).find((id) => isKindId(id, tagsById)) ?? null;

const change = (model, tagId, on) => ({
  [keyOf('tag', model.id, tagId)]: on === baseIds(model).includes(tagId) ? null : on ? 'add' : 'remove',
});

const toggleTag = (model, tagId) => put(change(model, tagId, !effectiveTags(model).includes(tagId)));

function setKind(model, kindId, tagsById) {
  const current = effectiveKind(model, tagsById);
  if (current === kindId) return;
  put({ ...(current && change(model, current, false)), ...(kindId && change(model, kindId, true)) });
}

const materialAncestors = (id, tagsById) => {
  const out = [];
  for (let p = tagsById.get(id)?.parent; p; p = tagsById.get(p)?.parent) out.push(p);
  return out;
};

function setMaterial(model, tagId, tagsById) {
  const current = effectiveTags(model);
  if (current.includes(tagId)) return put(change(model, tagId, false));
  const above = materialAncestors(tagId, tagsById);
  const replaced = current.filter((id) => above.includes(id) || materialAncestors(id, tagsById).includes(tagId));
  put(Object.assign({}, ...replaced.map((id) => change(model, id, false)), change(model, tagId, true)));
}

const attributeFamily = (id) => id.split('-')[0];

export function setAttribute(model, tagId, tagsById) {
  const family = attributeFamily(tagId);
  const current = effectiveTags(model).find(
    (id) => tagsById.get(id)?.type === 'attribute' && attributeFamily(id) === family);
  put({ ...(current && change(model, current, false)), ...(current !== tagId && change(model, tagId, true)) });
}

const allowedFor = (tag, kind) => !tag.kinds || Boolean(kind && tag.kinds.some((k) => kind === k || kind.startsWith(`${k}-`)));

const SCALE_TAG = /^scale-/;

export function renderTagEditor(container, model, tagsById, options = {}) {
  const { onChange: onEdit, compact = false, allScale = false } = options;
  container.replaceChildren();
  container.classList.toggle('tagedit-compact', compact);
  const redraw = () => renderTagEditor(container, model, tagsById, options);
  const nameOf = compact ? shortChipName : chipName;
  const on = new Set(effectiveTags(model));
  const tags = [...tagsById.values()];

  const rows = [
    { label: 'Kind', of: (t) => t.type === 'kind', parent: (t) => kindParent(t.id),
      pick: (id) => setKind(model, id === effectiveKind(model, tagsById) ? null : id, tagsById) },
    { label: 'Materials', of: (t) => t.type === 'material', parent: (t) => t.parent ?? null,
      pick: (id) => { expanded.add(id); setMaterial(model, id, tagsById); } },
    { label: 'Attributes', of: (t) => t.type === 'attribute'
        && (on.has(t.id) || (allScale && SCALE_TAG.test(t.id)) || allowedFor(t, effectiveKind(model, tagsById))),
      pick: (id) => setAttribute(model, id, tagsById) },
    { label: 'Tags', of: (t) => (t.type ?? 'tag') === 'tag' && !t.derived },
    { label: 'Theme', of: (t) => t.type === 'theme' },
    { label: 'Tech', of: (t) => t.type === 'tech' },
  ];

  const parentOf = new Map();
  for (const { of, parent } of rows) {
    if (!parent) continue;
    for (const t of tags.filter(of)) parentOf.set(t.id, parent(t));
  }
  const open = new Set();
  for (const id of [...on, ...expanded]) {
    for (let p = parentOf.get(id); p; p = parentOf.get(p)) open.add(p);
  }

  const stateOf = (id) => (on.has(id) ? 'only' : expanded.has(id) || open.has(id) ? 'open' : undefined);

  const all = [];
  for (const { label, of, parent, pick } of rows) {
    const own = tags.filter(of);
    if (!own.length) continue;
    const { chips } = makeChipStrip({
      label: `Set ${label.toLowerCase()}`,
      items: own.map((t) => ({
        id: t.id,
        name: nameOf(t),
        full: t.name ?? t.id,
        hint: t.description,
        parent: parent?.(t) ?? null,
        icon: t.type === 'kind' && !kindParent(t.id) ? kindIcon(t.id) : '',
      })),
      container,
      stable: compact,
      stateOf,
      onPick: (id) => {
        if (pick) pick(id);
        else { expanded.add(id); toggleTag(model, id); }
        redraw();
        onEdit?.();
      },
    });
    all.push(...chips);
  }

  syncChips(all, { stateOf });
  layoutChips(all);
}

