# Model names

How a workfile is named. The id of a model is `kit/name`; the kit says where it comes from, the name says what it is.

- **Say what it is.** The name agrees with the kind, checked on a render: a trowel is not a `knife`.
- **Thing first.** The thing, then its material, size, style or state: `tree-dead`, `wall-stone`, `chair-wood`. Fixed names stay whole: `coffee-table`, `fire-truck`, `electric-guitar`.
- **One word per thing.** Take the word the catalogue already uses: `sofa`, not `couch`; `wood`, not `wooden`. When the kind tree has a word for it, that one wins.
- **Normal spelling.** Words apart with hyphens as in the dictionary: `bear-trap`, `cannonball`.
- **No pack words.** Leave out what only says which pack it came from: `low-poly-`, `cartoon-`, `hilly-prop-`.
- **Number for another shape, letter for another colour.** `pine-2` is a second pine; `vase-b` is the same vase in another colour or material; `vase-2-b` is the second vase in its second colour. In a numbered set, `rock-3-2` is the second shape of set 3.
- **A word before a number.** When a word says what is different, use it: `table-oval`, not `table-3`. Numbers are for things that look alike, such as rocks. Large sets of buildings keep their number and get search words.
- **The colour letter comes last:** `pot-closed-b`, not `pot-b-closed`.
- **Numbers without zeros:** `anchor-2`, not `anchor-02`.
- **No `-a` or `-1` on a model without a second one.**

## Search words

People search with other words than the name. `catalog/data/search-words.json` keeps those:

- `words`: true for every model with that word in its name or kind (`sofa`: couch). Typos and joined spellings go here too.
- `models`: true for one model only (`ken-food/noodle-box`: chinese).

A word goes under `words` when it fits every such model, else under `models`. Order does not matter for search. The search boxes on the Judge, TBD, NPC and Reject pages use this file (catalog/app/search.js).

## Check

`node lint/names.mjs` checks every name against these rules. A word we no longer use goes in `names.avoid` in `lint/variables.json`, with the word that replaces it.

## Renaming

`node tools/names/rename.mjs <pairs.json | kit/old=new ...> [--words] [--write]` renames the files and their ids everywhere. `--words` keeps the old name as search words; use it when somebody could type the old name for this thing.
