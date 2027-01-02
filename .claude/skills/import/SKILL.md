---
name: import
description: Bring models from the TBD tab or a new source pack into the catalogue, in the catalogue's style and tagged, ending with a review page. Use when asked to add or import models, a source pack or a kit, adopt models from TBD, scale a kit, or fit a kit's building parts to the grid.
---

# Importing models

Passing lints is not done. They miss what gets imports sent back: pale or
illogical colours, thin parts and needless extras. Step 4 finds those, so never
skip it or do it on a part of the models.

Work in batches of at most 35 models, each with its own review. A new pack goes
through "New pack" first.

## 1. Prepare

    npm ci
    git clone --depth 1 https://github.com/Paumen/lp-sources ../lp-sources

- Read `docs/style_brief.md`, the style guide, `docs/kinds.md`, `docs/names.md`.
- Search `tools/review/log.json` for each name: what the PO said before about
  that model still holds.
- Render the TBD copies (`kits/tbd/<pack>/<name>.glb`) from front and back and
  look at each one. The TBD copy is the source, not the zip: some were edited.

## 2. Kind, name, materials

Per model, from what you saw:

- **Kind**: the deepest one that fits. Its peers are what you compare with in
  step 4, so a vague kind compares a pitcher with trays.
- **Limits**: `node lint/kind-rules.mjs <kind>`.
- **Materials**: what each part is made of. Never add one to get a colour past a
  lint.

## 3. Import

One JSON config for the batch, kept in the scratchpad; all options are in
`tools/import/README.md`. For a pack already on the catalogue's colour map, such
as Grab3D:

    { "kit": "grab3d", "map": "Taalei_Models_Grab3D", "bron": "Grab3D", "colormap": true,
      "modellen": [ { "bron": "<TBD name>", "naam": "<new name>", "kind": "<kind>",
                      "materialen": ["<material>"], "vlaggen": [] } ] }

Any other pack: leave out `colormap`, and give `schaal`, `drempel` and `banden`.

    node tools/import/import.mjs <config>
    node tools/import/add-to-catalog.mjs <config>

Don't write a converter of your own. Running `import.mjs` again overwrites later
edits to the glb; `add-to-catalog.mjs` can be run again after any tag change.

## 4. Compare with peers and fix

1. **Colour, measured**: `node tools/edit/colour/kind-colours.mjs show <kit/model> …`
   - `OTHER BAND`: recolour that part to what its peers use, unless the colour
     belongs to the thing. One colour, one meaning: housing, moving part, grip.
   - Then `kind-colours.mjs match <kit/model> …` for the shades. Grab3D models
     come in much too pale.
   - Glass parts: `glass-uv.mjs`, or `see-through.mjs` where the kind allows it.
2. **Peer sheets**: `node tools/renders/peer-sheet.mjs --out <scratchpad>/peers <kit/model> …`
   Are the peers the same sort of thing? If not, fix the kind or name peers
   yourself (`<kit/model>=<peer>,<peer>`).
3. **Judge**: sub agents with [peer-brief.md](peer-brief.md), then look at every
   sheet yourself. Name the worst miss of each model. Check first:
   - thin legs, rods, rails, handles
   - small extras and scenery the thing doesn't need
   - floating, sunken or illogical parts
   - size and proportions against the peers
4. **Fix only what you named**, on that part, with the tools in `docs/tools.md`.
   No standard round of thicker, shorter or fewer over all models: that was sent
   back most. Big simple models often need colour only.
5. Make new sheets of what you changed and look again.

## 5. Review

1. Rebuild and lint (`catalog-assets` §4, without `build-lists.mjs`).
2. Make the page with the `review` skill: every model, its TBD copy as `before`,
   and what you still doubt in `why`.
3. `review.mjs apply` takes the tags off new models with Try again or Undo, and
   leaves their files. Run `add-to-catalog.mjs` again for the Try again ones.
4. **Keep**: don't touch the model again. **Undo**: it goes back to TBD, so
   delete its workfile and take it out of the config. **Try again** without a comment: don't guess, ask the PO
   per model with two or three short options, rendered when it is about looks.

## 6. Finish

With only the kept models left in the config:

    node tools/import/add-to-catalog.mjs --off-tbd <config>

It takes them off the TBD list and deletes their copies in `../lp-sources`.
Commit those there, in a PR of its own. Then merge main: take its version of
generated files and rebuild.

## New pack

1. Put the zip in `kits/sources/<pack>/` and add a row to `BRONKITS` in
   `catalog/tools/bronkits.mjs`, like the rows there. A new artist also gets a
   row in `SOURCES` in `catalog/tools/build-catalog.mjs`. Kit slug: two words at
   most, with the artist's prefix (`ken-`, `kay-`, `quat-`).
2. `node catalog/tools/build-lists.mjs`, in the background: 5 to 10 minutes. It
   also changes and deletes files of other packs. Keep only this pack's:

       git -C ../lp-sources add 'kits/*/<pack>'
       git -C ../lp-sources restore .
       git -C ../lp-sources clean -fd kits

   and check that `tbd.json`, `reject.json`, `npc.json` and `packs.json` in
   `catalog/build` changed for this pack only.
3. Look at the TBD tab. Blank, black or grey models miss a texture or colour: set
   it in `catalog/data/preview-colors.json`.

## Scale and grid

- **`P09`** — A kit starts with one factor for all its models: `schaal` in the
  config, or `node tools/edit/shape/resize.mjs scale` for an existing kit. Find it
  with `node lint/catalog.mjs size`. A model may get its own `factor` after that.
- **`P15`** — Kits of one style whose packs share units are a collection: a row in
  `catalog/data/manifest.js` with `collection` and `kits`. They start from one
  factor.
- **Building parts** meet `P10` and `T13` of the style guide, in this order: one
  height factor that makes doorway walls 1.0 high, one width factor that brings
  the plain wall to the nearest tile width, `resize.mjs stretch` for parts within
  20% of a grid step, then `door-open.mjs` and `floor-slab.mjs`.
