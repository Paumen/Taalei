import { keyOf, merge, split, factsOf } from './feedback.mjs?v=7333a0179f';
import { readStore, writeStore } from './shared.js?v=fb26cf81a6';

const STORAGE_KEY = 'taalei-feedback-v1';
const OLD_KEYS = {
  tags: 'taaleiland-tagedits-v1',
  colours: 'taaleiland-kleurmerken-v1',
  comments: 'taaleiland-opmerkingen-v1',
  views: 'taaleiland-opmerking-zicht-v1',
  flags: 'taalei-flags-v1',
};

let entries = readStore(STORAGE_KEY);
let facts = new Map();
let kinds = new Set();
let open = {};
const listeners = [];
const editListeners = [];

const recount = () => { ({ open } = split(entries, facts, kinds)); };

function changed() {
  recount();
  for (const fn of listeners) fn();
}

function takeOver() {
  const old = Object.fromEntries(Object.entries(OLD_KEYS).map(([name, key]) => [name, readStore(key)]));
  const time = Date.now();
  const found = {};
  for (const [tag, edit] of Object.entries(old.tags)) {
    for (const id of edit.add) found[keyOf('tag', id, tag)] = [time, 'add'];
    for (const id of edit.remove) found[keyOf('tag', id, tag)] = [time, 'remove'];
  }
  for (const [id, own] of Object.entries(old.colours)) {
    for (const [hex, mark] of Object.entries(own)) found[keyOf('colour', id, hex)] = [time, mark];
  }
  for (const [id, text] of Object.entries(old.comments)) {
    found[keyOf('comment', id)] = [time, { text, ...(old.views[id] && { view: old.views[id] }) }];
  }
  for (const id of Object.keys(old.flags)) found[keyOf('flag', id)] = [time, true];
  if (!Object.keys(found).length) return;
  entries = merge(entries, found);
  if (!writeStore(STORAGE_KEY, entries)) return;
  for (const key of Object.values(OLD_KEYS)) localStorage.removeItem(key);
}

takeOver();
recount();

addEventListener('storage', (e) => {
  if (e.key !== STORAGE_KEY) return;
  entries = merge(entries, readStore(STORAGE_KEY));
  changed();
});

export const onChange = (fn) => listeners.push(fn);
export const onEdit = (fn) => editListeners.push(fn);
export const allEntries = () => entries;
export const openEntries = () => open;
export const valueOf = (type, id, detail) => open[keyOf(type, id, detail)]?.[1] ?? null;

export function valuesOf(type, id) {
  const start = `${type}|${id}|`;
  return Object.entries(open).filter(([key]) => key.startsWith(start)).map(([key, [, value]]) => [key.slice(start.length), value]);
}

export function setCatalog(models, tags) {
  facts = factsOf(models);
  kinds = new Set(tags.filter((t) => t.type === 'kind').map((t) => t.id));
  recount();
}

export function put(changes) {
  const time = Date.now();
  for (const [key, value] of Object.entries(changes)) {
    if (value !== null || entries[key]) entries[key] = [Math.max(time, (entries[key]?.[0] ?? 0) + 1), value];
  }
  writeStore(STORAGE_KEY, entries);
  changed();
  for (const fn of editListeners) fn();
}

export function mergeIn(remote) {
  const before = JSON.stringify(entries);
  entries = merge(entries, remote);
  if (JSON.stringify(entries) === before) return;
  writeStore(STORAGE_KEY, entries);
  changed();
}

export const clearAll = () => put(Object.fromEntries(Object.keys(open).filter((key) => !key.startsWith('flag|')).map((key) => [key, null])));

const countOf = (type, id) => Object.keys(open)
  .filter((key) => key.startsWith(`${type}|`) && (!id || key.split('|')[1] === id)).length;

export const counts = (id) => [
  { n: countOf('tag', id), one: 'tag edit', many: 'tag edits' },
  { n: countOf('colour', id), one: 'colour mark', many: 'colour marks' },
  { n: countOf('comment', id), one: 'comment', many: 'comments' },
].filter((part) => part.n > 0).map((part) => `${part.n} ${part.n === 1 ? part.one : part.many}`);
