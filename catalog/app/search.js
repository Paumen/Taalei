import { stamped } from './stamps.js?v=04e3ee3113';

let words = [];
let perModel = {};

export function setWords(data) {
  words = Object.entries(data.words).map(([word, also]) => [`-${word}-`, also.join(' ')]);
  perModel = data.models;
}

export async function loadWords() {
  const response = await fetch(stamped('../data/search-words.json'));
  if (response.ok) setWords(await response.json());
}

const texts = new Map();

function textOf(model) {
  const id = `${model.kit}/${model.name}`;
  let text = texts.get(id);
  if (!text) {
    const own = `-${model.name}-${model.kind ?? ''}-`;
    const also = words.filter(([word]) => own.includes(word)).map(([, list]) => list);
    text = ` ${[model.name, model.kit, model.kind ?? '', ...also, ...(perModel[id] ?? [])].join(' ').toLowerCase()}`;
    texts.set(id, text);
  }
  return text;
}

export function found(model, search, extra = '') {
  const text = `${textOf(model)} ${extra.toLowerCase()}`;
  const forms = (word) => [word, ...(word.length > 3 ? [word.replace(/s$/, ''), word.replace(/es$/, '')] : [])];
  return search.toLowerCase().split(/\s+/).filter(Boolean).every((word) => forms(word).some((form) => text.includes(form)));
}
