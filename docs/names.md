# Model names

How a workfile is named. The id of a model is `kit/name`; the kit says where it comes from, the name says what it is.

- **Say what it is.** The name agrees with the kind, checked on a render: a trowel is not a `knife`.
- **Thing first.** The thing, then its material, size, style or state: `tree-dead`, `wall-stone`, `chair-wood`. Fixed names stay whole: `coffee-table`, `fire-truck`, `electric-guitar`.
- **One word per thing.** Take the word the catalogue already uses: `sofa`, not `couch`; `wood`, not `wooden`. When the kind tree has a word for it, that one wins.
- **Normal spelling.** Words apart with hyphens as in the dictionary: `bear-trap`, `cannonball`.
- **No pack words.** Leave out what only says which pack it came from: `low-poly-`, `cartoon-`, `hilly-prop-`.
- **Number for another shape, letter for another colour.** `tree-pine-2` is a second pine; `vase-b` is the same vase in another colour or material; `vase-2-b` is the second vase in its second colour. In a numbered set, `rock-3-2` is the second shape of set 3.
- **A word before a number.** When a word says what is different, use it: `table-oval`, not `table-3`. Numbers are for things that look alike, such as rocks.
- **Buildings say which building.** `house-bungalow`, `house-villa`, `townhouse`, `shop-awning`, not `building-3`. Plain `house` is only for a classic house.
- **The colour letter comes last:** `pot-closed-b`, not `pot-b-closed`.
- **Numbers start at 1, letters at b.** Two beds are `bed-1` and `bed-2`; the first colour has no letter: `vase`, `vase-b`.
- **Numbers without zeros:** `anchor-2`, not `anchor-02`.
- **No number or `-a` on a model without a second one.**
- **Trees start with `tree-`:** `tree-oak`, `tree-pine`. Animals go by their own name: `tuna`, `pug`.
- **Potted plants end with `-potted`:** `cactus-potted`, `monstera-potted-large`.
- **A name another thing also has gets a word more:** `landmine` next to `mine`, `monster-cat` next to `cat`, `soda-cup` for a cup of soda.

## Search words

People search with other words than the name. `catalog/data/search-words.json` keeps those:

- `words`: true for every model with that word in its name or kind (`sofa`: couch). Typos and joined spellings go here too.
- `tags`: true for every model with that tag or a tag under it (`metal-gold`: golden).
- `colors`: a plain colour word and the palette bands it stands for (`red`: sienna). Empty when the palette has none.
- `models`: true for one model only (`ken-food/noodle-box`: chinese).

A word goes under `words` when it fits every such model, else under `models`. Order does not matter for search. The search boxes on the Catalog, Judge, TBD, NPC and Reject pages all use one search engine, `catalog/app/search.js`, which reads this file next to names, kinds, tags, colours and kits.

The palette names (`sienna`, `azure`) work as they are. Shape words (`big`, `small`, `tall`, `low`, `long`, `short`, `wide`, `narrow`, `flat`, `bulky`, `thin`) use the measured size, and for bulky and thin the thickness against the kind; next to another word they sort the results and hide nothing. They are set in `TRAITS` in `catalog/app/search.js`.

Words that are in no name and not in this file, such as breakfast or airport, come from `catalog/build/meaning.json`: a list of common English words with the model names closest in meaning, made by a language model. The page only reads the list. Rebuild it after adding or renaming many models: `pip install fastembed wordfreq better-profanity`, then `python3 catalog/tools/build-meaning.py` and `node catalog/tools/stamp.mjs`. When it links a word wrongly, add the right words above; those rank higher.

## Check

`node lint/names.mjs` checks every name against these rules. A word we no longer use goes in `names.avoid` in `lint/variables.json`, with the word that replaces it.

## Renaming

`node tools/names/rename.mjs <pairs.json | kit/old=new ...> [--words] [--write]` renames the files and their ids everywhere. `--words` keeps the old name as search words; use it when somebody could type the old name for this thing, not when the old name was wrong. When a word is dropped everywhere (`office-chair`), add it under `words` instead, so every model with the new word is found.

Every rename is logged in `catalog/data/old-names.json`: per model all names it had before, the wrong ones too. The search engine uses it only for a word it finds nowhere else.
