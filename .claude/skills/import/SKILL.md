---
name: import
description: Bring a source pack into the catalogue — add the pack so its models show on the TBD tab, turn models into workfiles with the importer, set the kit's scale and building grid, keep the source colours, check each model against the style brief, style guide and its kind in the catalogue, and end with a review page. Use when asked to add or import a source pack or kit, adopt models from TBD, scale a kit, or fit a kit's building parts to the grid.
---

# Importing a pack

Adopting models of a pack already on the TBD tab starts at §3; scaling a kit is
§4, the building grid §5.

## 1. Get the sources

    npm ci
    git clone --depth 1 https://github.com/Paumen/lp-sources ../lp-sources

`kits/sources`, `kits/reject`, `kits/tbd` and `kits/npc` are symlinks into that
repo. Zips, reject, TBD and NPC models are committed and pushed there; the lists
and thumbs under `catalog/build` here.

`BRONKITS` in `catalog/tools/bronkits.mjs` lists every pack. Check that this one
isn't there yet.

## 2. Add the pack

1. Put the zip in `kits/sources/<pack>/`.
2. Add a `BRONKITS` row:
   - `map` (the folder), `naam` (human name), `formaat` (`glb`, `gltf`, `obj`,
     `fbx`), `kit` (slug, `null` until adopted).
   - `source`: the artist's id, a row of `SOURCES` in
     `catalog/tools/build-catalog.mjs`. Add one for a new artist; leave it out
     when the artist is unknown.
   - where the pack needs them: `extraFormaten`, `submap`, `alleMappen`,
     `splitsPerMesh`, `schaalPerFormaat` (a factor per format, when one comes in
     other units).
3. Rebuild the lists (below).
4. Open the TBD tab (`catalog/app/tbd.html`) and look. Half-blank, black, grey or
   wrongly coloured models mean the pack's materials did not resolve. Fix by hand
   in `catalog/data/preview-colors.json`, keyed by pack and then by material or
   texture name; a texture whose name matches exactly still wins.

Two packs may share one kit slug: `build-lists.mjs` tells their workfiles apart
by `bron`, the pack's `naam`.

When the zip leaves out its textures, put them in a second zip in the same
folder, at most 1024 px, with a `texture-map.json` at its root: per model file a
`texture`, or `materials` by material name, each with a `texture` and an optional
`tint`. It beats every other source.

### Rebuild the lists

    node catalog/tools/build-lists.mjs

It takes 5 to 10 minutes and empties folders in lp-sources before refilling
them: run it in the background without a short time limit, and judge the diff
only when it is done. It also deletes TBD copies of models now in the catalogue,
so check the lp-sources diff before committing there.

## 3. Make workfiles

1. **Kit slug**: two words at most. Take the prefix the artist's other kits have
   in `catalog/data/manifest.js` (`ken-`, `kay-`, `quat-`, …), else the kit's own
   word. Set it as `kit` in the `BRONKITS` row.
2. **Look first**: for each kind, print the limits
   (`node lint/kind-rules.mjs <kind>`) and render its reference assets (`P06`).
3. **Config**: one JSON per pack, `tools/import/README.md` is the reference: scale
   (§4), source colour to band, textures, and a row per model with its kind,
   materials and flags. How many source colours to keep: the style guide's `P11`.
   Names follow `docs/names.md`, tags `catalog-assets` §1. Every tag id must
   already be a row in `catalog/data/tags.json`.
4. Run both, one importer at a time, since they share a texture cache:

       node tools/import/import.mjs <kit>.json
       node tools/import/add-to-catalog.mjs <kit>.json

   The second also writes the kit's row in `catalog/data/manifest.js`.

## 4. Scale

- **`P09`** — A kit starts with one factor for all of it: `schaal` in the config,
  or for an existing kit `node tools/edit/shape/resize.mjs scale` (`--to`, or
  `--by` when its models have factors of their own). Models may take their own
  factor after that; `taaleiland.schaal` in the file records it.
- **`P15`** — Kits of one style whose source packs share units form a collection:
  a `catalog/data/manifest.js` row with `collection` (slug) and `kits`, plus
  `name` when it differs from the slug. They start from one factor where their
  units allow, and keep their own folders, ids and rows.

After a rebuild, check the kit on `catalog/app/size-curves.html` and with
`node lint/catalog.mjs size`, which reports a kit far off the middle of its kinds' ranges.

One factor changes size, never proportions, so look at those too, when importing
and when rescaling. Render each model beside its kind's peers at the same scale:
are long parts too long, main features too small, or thin parts too thin or too
thick for the style brief (`S4`, `S4a`, `S4b`)? Fix what is off with the `stylize`
skill, a few models or the whole kit. Building parts keep to the grid (§5).

## 5. Building parts on the grid

Only for kits with building parts. The sizes a finished part must have are the
style guide's `P10` and `T13`. In this order:

1. **Kit factors**, on top of the kit's scale. The height factor makes doorway
   and window walls 1.0 high; the width factor makes the plain wall the nearest
   tile width. A kit without walls takes its floor tile and one factor. Apply
   them with `resize.mjs scale --by <width factor>` and
   `resize.mjs stretch --y <height factor / width factor>`. Ladders, catwalks,
   decks, docks, railings and chimneys take them too, ladders the height factor
   alone.
2. **Stretch** each part within 20% of the grid steps onto them with
   `resize.mjs stretch`, and tag it with its `grid` value.
3. **Doors**: `tools/edit/kind/door-open.mjs` brings openings to size; a loose
   door is stretched to match with `--door`.
4. **Floors**: `tools/edit/kind/floor-slab.mjs`.

## 6. Judge every model

Fix what is off against:

- the style brief, `S1`–`S6`
- the style guide and the `kind-rules` printout
- the catalogue: its peers, the current models of its kind, in this order

1. **Colours first, measured.** `node tools/edit/colour/kind-colours.mjs show
   <kit/model> …` sets each band and its shade against all peers. The lints pass a
   wrong colour, and a pack can be too light as a whole.
   - `OTHER BAND`: give the part the peers' colour with `recolour`, unless the
     colour belongs to the thing. Go part by part: body, panel, knobs, handles,
     glass, legs, trim.
   - Windows and lenses: the `glass` band, then `glass-uv`.
   - `LIGHTER`, `DARKER`: `kind-colours.mjs match <kit/model> …`, after the bands.
2. **Sheets.** `node tools/renders/peer-sheet.mjs --out <scratchpad>/peers
   <kit/model> …` puts each model above 4 peers at one scale. Look at the picked
   peers; name better ones yourself where the kind is mixed.
3. **Sub agents** judge the sheets with [peer-brief.md](peer-brief.md), as
   written: colour, light and dark, materials, shape, size, thickness, detail,
   roundness, glitches. An answer that skips a line goes back.
4. **Look yourself** at every sheet with a miss, and at a few called good. Fix,
   then run `show` again and make new sheets of what changed.

Compare it with its source too, close up, from the front, back and below: eyes,
beaks, feet, stems and where two parts meet.

## 7. Rebuild and review

1. Group variants, rebuild, look and lint (`catalog-assets` §2 and §4), with the
   lists. Fix what `node lint/names.mjs` finds with `node tools/names/rename.mjs`.
2. End with a `review` page before the PR is merged, with all imported models on
   it. Give each the source model as `before`, turned to the workfile's pose, and
   put every miss against the brief, the guide or the kind's peers in `why`.
