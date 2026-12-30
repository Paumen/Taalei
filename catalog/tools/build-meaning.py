#!/usr/bin/env python3
import json
import re
from collections import Counter
from pathlib import Path

import numpy as np
from better_profanity import profanity
from fastembed import TextEmbedding
from wordfreq import top_n_list

ROOT = Path(__file__).resolve().parents[2]
MODELS = ['sentence-transformers/all-MiniLM-L6-v2', 'minishlab/potion-base-8M']
WORDS = 16000
WELL_KNOWN = 5
MOST = 24
LEAST = 0.36
AT_LEAST_NAMES = 10
FLOOR = 0.32
NEAR_BEST = 0.68


def unit(rows):
    rows = np.array(list(rows), dtype=np.float32)
    return rows / np.linalg.norm(rows, axis=1, keepdims=True)


def main():
    data = json.loads((ROOT / 'catalog/build/catalog-list.json').read_text())
    search = json.loads((ROOT / 'catalog/data/search-words.json').read_text())
    kinds = {tag['id']: tag['name'].lower() for tag in data['tags']}

    texts = {}
    counts = Counter()
    for model in data['models']:
        base = re.sub(r'(-(\d+|[a-z]|anim))+$', '', model['name'])
        name = base.replace('-', ' ')
        kind = kinds.get(model.get('kind'), '')
        texts[name if not kind or kind in name else f'{name} ({kind})'] = base
        slug = f"-{model['name']}-{model.get('kind') or ''}-"
        counts.update(set(re.findall(r'[a-z]+', f'{slug} {kind}')))
    known = {word for word, count in counts.items() if count >= WELL_KNOWN}
    for section in ('words', 'tags', 'colors'):
        known.update(word for key, also in search[section].items() for word in ([key] if section == 'colors' else also))

    known.update(band['name'] for band in data['bands'])

    def is_known(word):
        return any(form in known for form in (word, f'{word}s', re.sub(r's$', '', word), re.sub(r'es$', '', word)))

    profanity.load_censor_words()
    words = [word for word in top_n_list('en', WORDS)
             if re.fullmatch(r'[a-z]{3,}', word) and not is_known(word) and not profanity.contains_profanity(word)]

    labels = list(texts)
    near = 0
    for name in MODELS:
        model = TextEmbedding(name)
        near = near + unit(model.embed(words, batch_size=256)) @ unit(model.embed(labels, batch_size=256)).T / len(MODELS)

    names = sorted(set(texts.values()))
    place = {name: at for at, name in enumerate(names)}
    out = {}
    for word, row in zip(words, near):
        best = {}
        for at in np.argsort(-row)[:MOST * 2]:
            limit = FLOOR if len(best) < AT_LEAST_NAMES else LEAST
            if row.max() < LEAST or row[at] < max(limit, row.max() * NEAR_BEST) or len(best) == MOST:
                break
            best.setdefault(texts[labels[at]], round(float(row[at]) * 100))
        if best:
            out[word] = [n for name, score in best.items() for n in (place[name], score)]

    used = sorted({at for row in out.values() for at in row[::2]})
    moved = {at: i for i, at in enumerate(used)}
    for row in out.values():
        row[::2] = [moved[at] for at in row[::2]]
    lines = ',\n'.join(f'  {json.dumps(word)}: {json.dumps(row, separators=(",", ":"))}' for word, row in sorted(out.items()))
    path = ROOT / 'catalog/build/meaning.json'
    path.write_text(f'{{\n "names": {json.dumps([names[at] for at in used], separators=(",", ":"))},\n "words": {{\n{lines}\n }}\n}}\n')
    print(f'{len(out)} of {len(words)} words linked to {len(used)} model names, {path.stat().st_size // 1024} kB')


main()
