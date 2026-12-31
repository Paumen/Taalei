const KEEP_CLOSED = 90 * 24 * 3600 * 1000;
const INTRO = 'Flags, comments, tag changes and colour marks from the catalogue page. The page and tools/feedback write this list.';

export const keyOf = (type, id, detail) => [type, id, detail].filter((part) => part !== undefined).join('|');

const sorted = (entries) => Object.entries(entries).sort(([a], [b]) => (a < b ? -1 : 1));

export function merge(a, b) {
  const out = { ...a };
  for (const [key, entry] of Object.entries(b)) if (!out[key] || entry[0] > out[key][0]) out[key] = entry;
  const oldest = Date.now() - KEEP_CLOSED;
  return Object.fromEntries(sorted(out).filter(([, [time, value]]) => value !== null || time > oldest));
}

export const format = (entries) => `${INTRO}\n\n\`\`\`json\n{\n${
  sorted(entries).map(([key, entry]) => `${JSON.stringify(key)}:${JSON.stringify(entry)}`).join(',\n')
}\n}\n\`\`\`\n`;

export function parse(body) {
  const json = /```json\s*\n([\s\S]*?)\n```/.exec((body ?? '').replace(/\r\n/g, '\n'));
  if (!json) throw new Error('The list on GitHub cannot be read');
  return JSON.parse(json[1]);
}

export const factsOf = (models) => new Map(models.map((m) => [m.id, {
  kind: m.kind ?? null, ids: new Set([...(m.tags ?? []), ...(m.kind ? [m.kind] : [])]), colors: new Set(m.colors ?? []),
}]));

function isMet(entries, key, value, facts, kinds) {
  const [type, id, detail] = key.split('|');
  const own = facts.get(id);
  if (!own) return false;
  if (type === 'colour') return own.colors.has(detail) === (value === 'add');
  if (type !== 'tag') return false;
  if (value === 'remove') return !own.ids.has(detail);
  const movedOn = kinds.has(detail) && own.kind && entries[keyOf('tag', id, own.kind)]?.[1] !== 'remove';
  return own.ids.has(detail) || Boolean(movedOn);
}

export function split(entries, facts, kinds) {
  const open = {};
  const met = {};
  for (const [key, entry] of sorted(entries)) {
    if (entry[1] === null) continue;
    (isMet(entries, key, entry[1], facts, kinds) ? met : open)[key] = entry;
  }
  return { open, met };
}

export function sections(open) {
  const out = {};
  for (const [key, [, value]] of sorted(open)) {
    const [type, id, detail] = key.split('|');
    if (type === 'tag') ((out.tags ??= {})[detail] ??= { add: [], remove: [] })[value].push(id);
    else if (type === 'colour') ((out.colours ??= {})[id] ??= {})[detail] = value;
    else if (type === 'flag') (out.flags ??= []).push(id);
    else {
      (out.comments ??= {})[id] = value.text;
      if (value.view) (out.views ??= {})[id] = value.view;
    }
  }
  return out;
}
