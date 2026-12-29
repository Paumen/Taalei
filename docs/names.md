# Model names

How a workfile is named. The id of a model is `kit/name`; the kit says where it comes from, the name says what it is.

- **Say what it is.** The name agrees with the kind, checked on a render: a trowel is not a `knife`.
- **Thing first.** The thing, then what sets it apart: `tree-dead`, `wall-window`. Older names do not all follow this yet.
- **One word per thing.** Take the word the catalogue already uses: `sofa`, not `couch`. When the kind tree has a word for it, that one wins.
- **Normal spelling.** Words apart with hyphens as in the dictionary: `bear-trap`, `cannonball`.
- **No pack words.** Leave out what only says which pack it came from: `low-poly-`, `cartoon-`, `hilly-prop-`.
- **Numbers without zeros:** `anchor-2`, not `anchor-02`.
- **No `-a` or `-1` on a model without a second one.**

## Search words

People search with other words than the name. `catalog/data/search-words.json` keeps those:

- `words`: true for every model with that word in its name or kind (`sofa`: couch). Typos and joined spellings go here too.
- `models`: true for one model only (`ken-food/noodle-box`: chinese).

A word goes under `words` when it fits every such model, else under `models`. Order does not matter for search.

## Renaming

`node tools/names/rename.mjs <pairs.json | kit/old=new ...> [--words] [--write]` renames the files and their ids everywhere. `--words` keeps the old name as search words; use it when somebody could type the old name for this thing.
