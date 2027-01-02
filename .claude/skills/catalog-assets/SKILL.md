---
name: catalog-assets
description: Work on the Taalei catalogue — set tags and variants on models already in the catalogue, work lint errors, and run the rebuilds and lints. Use when asked to tag or group catalogue models, fix a lint error, or rebuild the catalogue pages and thumbnails. Adding a source pack is the import skill.
---

# Working on the catalogue

What a model must be is in `docs/asset_style_guide.md`, how it looks in
`docs/style_brief.md`. Before changing a model, print its limits:
`node lint/kind-rules.mjs <kind | kit/model>`.

The order: lint baseline (§4), change (§1–§3), rebuild, look, lint (§4). A lint
error starts at §5.

## 1. Tags

Set in `catalog/data/tags.json`, per model, as `<kit>/<name>`. Which tags a
model takes: the style guide's §3, and `docs/kinds.md` for its kind. What each
tag means: its `description` in the file.

- Every id must already be a row in the file.
- Never write these by hand: `animation`, `size` and the artist tags (`kay`,
  `ken`, `qua`, …); `build-catalog.mjs` derives them.
- Material subtypes follow the tree in `lint/materials.json`, not the id: `bark`
  is not under `wood`, `wick` is under `textile`, and the `special-*` materials
  are not under `special`.

## 2. Variants

Group what reads as one thing, following the style guide's §7, in
`catalog/data/asset_variants.json`: `members`, `main`, `type`. Name and triangle
count propose a group; shape and a render confirm it before you write it down.
`type` is `detail-variant`, `color-variant`, `maatvariant` or `set-variant`. A
cluster's id is its `main`, so each `main` leads one cluster only.

## 3. Colour and geometry

Pick a tool from "Editing models" in `docs/tools.md`; they edit the workfile in
place. Baked shading is kept: the light-to-dark tones carry over, never
flattened to one colour. Most materials force one band, so pick the material by
the band you want, and check both in the `kind-rules` printout first.

## 4. Rebuild, look, lint

1. **Baseline**, before the first change: run every lint `docs/tools.md` lists
   and keep the output. The catalogue has findings that aren't yours.
2. **Rebuild**, in this order:

       node catalog/tools/backfaces.mjs
       node catalog/tools/build-catalog.mjs
       node catalog/tools/size-curves.mjs
       node catalog/tools/build-thumbs.mjs --jobs 4

   Only for a new pack, or when rejects, NPC entries or preview colours changed,
   also run `node catalog/tools/build-lists.mjs`, and undo what it does to other
   packs (import skill, "New pack").
3. **Look** at the models you touched, on their own and beside at least two
   catalogue models of their group at locked scale. Reading the numbers is not
   looking.

       node tools/renders/render.mjs <dir> --out <out> --views iso --sheet --sheet-only --lock-scale

   `--compare` puts several models in one scene against a grid and a ruler, to
   judge one kit's size against another's.
4. **Lint** again and compare with the baseline: no new findings. Report what
   does not fit rather than bending it silently.
5. Check in `git status` that nothing outside the set you meant was written.

Good to know:

- The tools redo only what changed. After a colormap change, run
  `build-thumbs.mjs` with `--force`.
- New models have no flat thumb until the daily `flat-thumbs` workflow runs.
- After editing a script or stylesheet of the catalogue pages, run
  `node catalog/tools/stamp.mjs`.
- In `catalog/build/catalog.json`, `bands` and `mat` are counts; the bands are in
  `cells` as `"column,row"`, the materials in `tags`. `wdh` ends with height.
- When main has moved on, merge `tags.json` by content and rebuild the generated
  files instead of merging them.

## 5. Working a lint error

Render at every step that compares models.

### A model off its kind's size range

1. **The kit.** Is the whole kit too large or too small? `node lint/catalog.mjs size`
   lists kits that are off, and `catalog/app/size-curves.html` shows their
   curves. Then plan one scale change for the kit (import skill, `P09`). The
   factor is right when it clears more findings than it causes on the other side.
2. **Kit consistency.** Does the source scale some groups differently, as a grid
   kit's building parts? Prove it by measuring every model in the kit and naming
   which are on the other scale. One model alone is not a group.
3. **Kind.** Is the model in the right kind? See `docs/kinds.md` §3.
4. **Peers.** Do other models of the kind also have findings? Render them beside
   the model to check they are real peers.
5. **Scale tag.** Add `scale-big` or `scale-small` only when you can show the
   model is meant as a larger or smaller version: a small and a large one in the
   same kit, a ladder with clearly more steps than usual.

### A model over its band budget (`G13`)

1. Does the model need these colours to read as what it is?
2. Would a material lose much detail with one colour fewer? If not, merge it
   with `tools/edit/colour/recolour.mjs`.
3. When every colour is needed, check the kind's other models. If they share the
   problem, propose raising `bands.max` on the kind. Do not set it.

### Any other lint error

Repair it with the tool `docs/tools.md` names for that lint, render, and run the
other lints. Put back every model that did not get better, and report what
cannot be repaired without harming it.
