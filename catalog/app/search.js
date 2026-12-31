import { stamped } from './stamps.js?v=04e3ee3113';
import { kindChain } from './shared.js?v=314fa5c08e';

const WEIGHT = {
  namePhrase: 14, name: 10, firstWord: 2, kindPhrase: 8, kind: 7, kindPart: 5, kindAbove: 3, kindHint: 2,
  alsoPhrase: 8, also: 6, alsoPart: 3, tag: 4, mixed: 0.4, color: 3, kit: 3, meaning: 5, trait: 60, traitNamed: 3, traitAlone: 0.9, nameLength: 0.08,
};
const GRADE = { exact: 1, stem: 0.95, prefix: 0.8, inside: 0.6, old: 0.5, typo: 0.6 };

const SKIP = new Set(['a', 'an', 'the', 'of', 'with', 'and', 'or', 'for', 'in', 'on', 'to', 'some', 'something', 'thing', 'things', 'stuff', 'any', 'my']);
const SHADES = new Set(['light', 'mid', 'dark']);
const EXCLUDE = new Set(['not', 'without', 'no']);
const longest = ({ wdh }) => wdh && Math.max(...wdh);
const bulk = ({ wdh, thickRel = 1 }) => wdh && (thickRel * Math.cbrt(wdh[0] * wdh[1] * wdh[2])) / Math.max(...wdh);
const TRAITS = new Map([
  [['big', 'large', 'huge', 'giant'], longest],
  [['small', 'little', 'tiny', 'mini', 'short'], (m) => -longest(m)],
  [['tall', 'high'], ({ wdh }) => wdh?.[2]],
  [['low'], ({ wdh }) => -wdh?.[2]],
  [['long'], ({ wdh }) => wdh && Math.max(wdh[0], wdh[1])],
  [['wide', 'broad'], ({ wdh }) => wdh?.[0]],
  [['narrow'], ({ wdh }) => -wdh?.[0]],
  [['flat'], ({ wdh }) => wdh && -wdh[2] / Math.max(wdh[0], wdh[1])],
  [['bulky', 'chunky', 'thick', 'fat', 'stout'], bulk],
  [['thin', 'slim', 'skinny', 'slender'], (m) => -bulk(m)],
].flatMap(([list, of]) => list.map((word) => [word, of])));

let words = { words: {}, tags: {}, colors: {}, models: {} };
let oldNames = {};
let meaning = { names: [], words: {} };

export async function loadWords() {
  const [now, old, near] = await Promise.all(['../data/search-words.json', '../data/old-names.json', '../build/meaning.json']
    .map((path) => fetch(stamped(new URL(path, import.meta.url).href))));
  if (now.ok) words = await now.json();
  if (old.ok) oldNames = (await old.json()).models;
  if (near.ok) meaning = await near.json();
}

const tokens = (text) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replaceAll('×', 'x').split(/[^a-z0-9]+/).filter((word) => word && !SKIP.has(word));

function stem(word) {
  if (word.length < 4 || /\d/.test(word)) return word;
  return word.replace(/(ss|x|z|ch|sh)es$/, '$1').replace(/([^sui])s$/, '$1')
    .replace(/(ies|ie|y)$/, 'i').replace(/(f|fe|ve)$/, 'v');
}

const joined = (list) => list.flatMap((_, i) => [2, 3]
  .filter((n) => i + n <= list.length).map((n) => list.slice(i, i + n).join('')));

function typos(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return Infinity;
  let before = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return Infinity;
    [before, last] = [last, row];
  }
  return last[b.length];
}

const memo = (make) => {
  const made = new Map();
  return (key) => {
    if (!made.has(key)) made.set(key, make(key));
    return made.get(key);
  };
};

const all = (list, weight) => list.map((token) => [token, weight]);

const best = (pairs) => {
  const out = new Map();
  for (const [token, weight] of pairs) out.set(token, Math.max(out.get(token) ?? 0, weight));
  return [...out];
};

const alsoPairs = (list) => list.map(tokens).flatMap((own) => (own.length > 1
  ? [...all(joined(own), WEIGHT.alsoPhrase), ...all(own, WEIGHT.alsoPart)]
  : all(own, WEIGHT.also)));

const hint = (text = '') => text.replace(/^Power: [^.]*\./, '').replace(/\bNot: .*/s, '').replace(/\([^)]*→[^)]*\)/g, '');

export function makeSearch(models, names = {}) {
  let search = null;
  return (text) => {
    if (!text.trim()) return null;
    search ??= buildSearch(models, names);
    return search(text);
  };
}

function buildSearch(models, { tags = new Map(), kits = new Map(), bands = [] }) {
  const index = new Map();
  const oldIndex = new Map();
  const stems = new Map();
  const lengths = new Map();
  const byBase = new Map();

  const put = (into, id, token, weight) => {
    if (!into.has(token)) into.set(token, new Map());
    const own = into.get(token);
    own.set(id, (own.get(id) ?? 0) + weight);
  };

  const colorWords = new Map();
  const hexOf = new Map(bands.map((b) => [b.name, b.hex]));
  const nameColor = (hex, list) => colorWords.set(hex, [...(colorWords.get(hex) ?? []), ...list]);
  for (const [word, names] of Object.entries(words.colors ?? {})) {
    index.set(word, new Map());
    for (const name of names) nameColor(hexOf.get(name), [word]);
  }
  for (const [name, hex] of hexOf) {
    const own = tokens(name);
    if (!tags.has(name)) nameColor(hex, [own[0], ...joined(own)]);
  }

  const alsoRows = Object.entries(words.words).map(([word, list]) => [`-${word}-`, alsoPairs(list)]);
  const alsoIn = (slug) => alsoRows.filter(([word]) => slug.includes(word)).flatMap(([, pairs]) => pairs);

  const kindPairs = memo((kind) => {
    const [own, ...parents] = kindChain(kind).reverse()
      .map((id) => tokens(tags.get(id)?.name ?? id.slice(id.lastIndexOf('-') + 1)));
    const hints = hint(tags.get(kind)?.description).split(/[,.:;]| or /).map(tokens);
    return [
      ...best([...all(joined(own), WEIGHT.kindPhrase), ...all(own, own.length > 1 ? WEIGHT.kindPart : WEIGHT.kind), ...all(parents.flat(), WEIGHT.kindAbove)]),
      ...best(hints.flatMap((list) => all([...list, ...joined(list)], WEIGHT.kindHint))),
    ];
  });

  const tagPairs = memo((id) => kindChain(id).filter((part) => part === id || tags.has(part)).flatMap((part) => {
    const own = tokens(tags.get(part)?.name ?? part);
    const also = alsoPairs(words.tags?.[part] ?? []);
    if (own.length < 2 || !SHADES.has(own.at(-1))) return [...all([...own, ...joined(own)], WEIGHT.tag), ...also];
    const base = own.slice(0, -1);
    return [...all([...base, own.join(''), [own.at(-1), ...base].join('')], WEIGHT.tag), ...also];
  }));

  const kitPairs = memo((kit) => [kit, kits.get(kit)?.name ?? ''].map(tokens)
    .flatMap((list) => all([...list, ...joined(list)], WEIGHT.kit)));

  for (const model of models) {
    const { id } = model;
    const field = (pairs) => {
      for (const [token, weight] of pairs) put(index, id, token, weight);
    };

    const base = model.name.replace(/(-(\d+|[a-z]|anim))+$/, '');
    byBase.set(base, [...(byBase.get(base) ?? []), id]);

    const name = tokens(model.name);
    lengths.set(id, name.length);
    field(best([...all(joined(name), WEIGHT.namePhrase), ...all(name, WEIGHT.name)]));
    field(all(name.slice(0, 1), WEIGHT.firstWord));
    if (model.kind) field(kindPairs(model.kind));
    field(best([...alsoIn(`-${model.name}-${model.kind ?? ''}-`), ...alsoPairs(words.models[id] ?? [])]));
    const materials = (model.tags ?? []).filter((tag) => tags.get(tag)?.type === 'material');
    const share = WEIGHT.mixed + (1 - WEIGHT.mixed) / Math.max(1, materials.length);
    field(best((model.tags ?? []).flatMap((tag) => (materials.includes(tag)
      ? tagPairs(tag).map(([token, weight]) => [token, weight * share])
      : tagPairs(tag)))));
    field(best([model.kit, model.collection].filter(Boolean).flatMap(kitPairs)));

    const colors = model.colors ?? [];
    field(best(all(colors.flatMap((hex) => colorWords.get(hex) ?? []), WEIGHT.color * (0.5 + 0.5 / colors.length))));

    for (const old of oldNames[id] ?? []) {
      const list = tokens(old);
      for (const token of new Set([...list, ...joined(list)])) put(oldIndex, id, token, WEIGHT.name);
    }
  }

  for (const token of index.keys()) stems.set(stem(token), [...(stems.get(stem(token)) ?? []), token]);
  const vocabulary = [...index.keys()];

  const meantStems = new Map(Object.keys(meaning.words).map((word) => [stem(word), word]));

  function meant(word) {
    const row = meaning.words[Object.hasOwn(meaning.words, word) ? word : meantStems.get(stem(word))];
    if (!row) return [];
    const hits = new Map();
    for (let i = 0; i < row.length; i += 2) {
      for (const id of byBase.get(meaning.names[row[i]]) ?? []) hits.set(id, (WEIGHT.meaning * row[i + 1]) / 100);
    }
    return hits.size ? [{ hits, grade: 1, meant: true }] : [];
  }

  function closest(word) {
    if (word.length < 3 || /\d/.test(word)) return [];
    if (word.length === 3) return vocabulary.filter((t) => t.length === 4 && t[0] === word[0] && typos(word, t, 1) === 1);
    const max = word.length < 7 ? 1 : 2;
    let least = max + 1;
    let found = [];
    for (const token of vocabulary) {
      if (token.length < 3) continue;
      const whole = typos(word, token, max);
      const start = token.length > word.length ? typos(word, token.slice(0, word.length), 1) + 0.5 : Infinity;
      const off = Math.min(whole, start) + (token[0] === word[0] ? 0 : 0.4);
      if (off < least) [least, found] = [off, []];
      if (off === least && Number.isFinite(off)) found.push(token);
    }
    return found;
  }

  const from = (list, grade, source = index) => list.map((token) => ({ hits: source.get(token), grade, token }));
  const exactly = (word) => from(stems.get(stem(word)) ?? [], GRADE.stem)
    .map((e) => (e.token === word ? { ...e, grade: GRADE.exact } : e));

  const expand = memo((word) => {
    const tries = [
      () => {
        const exact = exactly(word);
        if (exact.length || word.length < 2 || /^\d/.test(word)) return [...exact, ...meant(word)];
        return [...from(vocabulary.filter((t) => t.startsWith(word)), GRADE.prefix), ...meant(word)];
      },
      () => (word.length > 3 ? from(vocabulary.filter((t) => t.includes(word)), GRADE.inside) : []),
      () => from([...oldIndex.keys()].filter((t) => stem(t) === stem(word)), GRADE.old, oldIndex),
      () => from(closest(word), GRADE.typo).map((e) => ({ ...e, typo: true })).sort((a, b) => b.hits.size - a.hits.size),
    ];
    let out = [];
    for (const attempt of tries) {
      out = attempt();
      if (out.length) break;
    }
    return out;
  });

  function scoresOf(word, list = expand(word)) {
    const scores = new Map();
    for (const { hits, grade } of list) {
      for (const [id, weight] of hits) scores.set(id, Math.max(scores.get(id) ?? 0, weight * grade));
    }
    return scores;
  }

  const fixOf = (word) => {
    const [first] = expand(word);
    return first?.typo ? first.token : null;
  };

  const byId = new Map(models.map((model) => [model.id, model]));

  function placeIn(pool, trait) {
    const values = new Map([...pool.keys()].map((id) => [id, trait(byId.get(id))]).filter(([, value]) => Number.isFinite(value)));
    const sorted = [...values.values()].sort((a, b) => a - b);
    const first = new Map();
    sorted.forEach((value, at) => { if (!first.has(value)) first.set(value, at / Math.max(1, sorted.length - 1)); });
    return (id) => first.get(values.get(id)) ?? 0;
  }

  function read(text) {
    const wanted = [];
    const unwanted = [];
    let skipNext = false;
    const path = text.trim().replace(/^.*kits\/workfiles\//, '').replace(/\.glb$/, '');
    for (const part of path.split(/\s+/)) {
      if (EXCLUDE.has(part.toLowerCase())) { skipNext = true; continue; }
      const list = tokens(part);
      if (!list.length) continue;
      (skipNext || part.startsWith('-') ? unwanted : wanted).push(...list);
      skipNext = false;
    }
    return { wanted, unwanted, path };
  }

  return function search(text) {
    const { wanted, unwanted, path } = read(text);
    const notes = [];
    const terms = wanted.map((word) => (TRAITS.has(word)
      ? { word, trait: TRAITS.get(word), scores: scoresOf(word, exactly(word)) }
      : { word, fixed: fixOf(word), scores: scoresOf(word) }));

    const phrased = new Set();
    for (let i = 0; i < terms.length; i++) {
      for (const n of [2, 3]) {
        const span = terms.slice(i, i + n);
        if (span.length < n) continue;
        const phrase = span.map((t) => t.fixed ?? t.word).join('');
        const exact = exactly(phrase);
        if (!exact.length) continue;
        const scores = scoresOf(phrase, exact);
        for (const term of span) {
          if (!term.trait && !term.fixed && expand(term.word)[0]?.typo) term.scores = new Map();
          phrased.add(term);
          for (const [id, score] of scores) term.scores.set(id, Math.max(term.scores.get(id) ?? 0, score));
        }
      }
    }

    const traits = terms.filter((term) => term.trait);
    const known = terms.filter((term) => !term.trait && term.scores.size);
    const missing = terms.filter((term) => !term.trait && !term.scores.size && term.word.length > 1);
    if (!known.length && !traits.length && !missing.length && !unwanted.length) return null;

    for (const term of known) {
      const list = expand(term.word);
      if (term.fixed) notes.push(`${list.slice(0, 2).map((e) => `“${e.token}”`).join(' and ')} for “${term.word}”`);
      else if (list.every((e) => e.meant) && !phrased.has(term)) notes.push(`related to “${term.word}”`);
    }
    if (missing.length) notes.push(`nothing for ${missing.map((term) => `“${term.word}”`).join(', ')}`);

    const count = new Map();
    const scores = new Map();
    if (!known.length && !missing.length) for (const { id } of models) scores.set(id, 0);
    for (const term of known) {
      const rare = Math.log(1 + models.length / term.scores.size);
      for (const [id, score] of term.scores) {
        count.set(id, (count.get(id) ?? 0) + 1);
        scores.set(id, (scores.get(id) ?? 0) + score * rare);
      }
    }
    const most = Math.max(0, ...count.values());
    for (const [id, hits] of count) if (hits < most) scores.delete(id);
    if (most < known.length) notes.push('no model has all words, closest shown');

    for (const word of unwanted) for (const id of scoresOf(word, expand(word).filter((e) => !e.meant)).keys()) scores.delete(id);
    const shaped = traits.map((term) => ({ named: term.scores, place: placeIn(scores, term.trait) }));
    for (const [id, score] of scores) {
      const shape = shaped.reduce((sum, { named, place }) =>
        sum + (named.get(id) ?? 0) * WEIGHT.traitNamed + place(id) * WEIGHT.trait, 0);
      if (!known.length && !shaped.every(({ named, place }) => named.has(id) || place(id) >= WEIGHT.traitAlone)) {
        scores.delete(id);
        continue;
      }
      scores.set(id, (score + shape) * (1 - WEIGHT.nameLength * Math.min(6, lengths.get(id) - 1)));
    }
    if (scores.has(path)) scores.set(path, Infinity);
    return { scores, note: notes.join(' · ') };
  };
}
