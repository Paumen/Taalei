---
name: import
description: Bring a source pack into the catalogue — add the pack so its models show on the TBD tab, turn models into workfiles with the importer, set the kit's scale and building grid, keep the source colours, check each model against the style brief, style guide and its kind in the catalogue, and end with a review page. Use when asked to add or import a source pack or kit, adopt models from TBD, scale a kit, or fit a kit's building parts to the grid.
---

# Importing a pack

The steps in order. `docs/asset_style_guide.md` says what a finished model
must be, `docs/style_brief.md` how it must look. Before working a kind, print its limits:

    node lint/kind-rules.mjs <kind | kit/model> [tags]

Canon binds every step: ask before reading earlier commits or PRs (C12), and
no new code comments (C06).

## 1. Is the source pack already in the repo?

`catalog/tools/bronkits.mjs` (`BRONKITS`) lists every pack; the zips sit in
`kits/sources/<pack>/`. `kits/sources`, `kits/reject`, `kits/tbd` and `kits/npc` are
symlinks into Paumen/lp-sources; clone it first:

    git clone --depth 1 https://github.com/Paumen/lp-sources ../lp-sources

Zips and reject, TBD and NPC models are committed and pushed in that repo; the
lists and thumbs under `catalog/build` in this one.

## 2. Add a source pack

Put the zip in `kits/sources/<pack>/` and add a `BRONKITS` row: `map` (the
folder), `naam` (human name), `kit` (slug, `null` until adopted), `formaat`
(`glb`, `gltf`, `obj`, `fbx`), plus `extraFormaten`, `submap`, `alleMappen`,
`splitsPerMesh` or `schaalPerFormaat` (a factor per format, for a format that
comes in other units than the rest of the pack) where the pack needs them. Two packs may share one kit slug;
`build-lists.mjs` then matches each pack only against the workfiles whose
`bron` is that pack's `naam`.

    node catalog/tools/build-lists.mjs

Then open the TBD tab (`catalog/app/tbd.html`) and look. The previews colour
themselves from the source texture, or from an average when the material
carries no map — half-blank, black or grey models mean the pack's materials did
not resolve. A pack whose only image is not the map the material asks for gets
that image anyway, so wrongly mapped colour is the same failure. Fix either by
hand in `catalog/data/preview-colors.json`, keyed by pack and then by material or
texture name; a hand colour beats every texture but an exact name match.
A pack whose zip leaves out its textures can take them in a second zip in the
same folder, with a `texture-map.json` at its root: per model file, a `texture`
for the whole model or `materials` by material name, each with a `texture` and
an optional `tint`. Models are matched by file name, textures by file name, and
the map beats every other source.
A map a preview carries goes in at 1024 texels at most, boxed down by a whole
factor: a card holds its texture for as long as it is on the page, so a larger
one costs the tab once per model in the pack.

A kit slug goes by artist: `ken-` (Kenney), `kay-` (KayKit), `isa-` (Isa),
`quat-` (Quaternius), `rgp-` (RG Poly), `ipoly-` (iPoly3D), `rey-` (reyshapes), `rgs-` (Rgsdev), `3dm-` (3dmodelscc0), `aq-` (AssetQuest), `m3-` (M3), `avra-` (Avramania); anything else takes the kit's own word. Two words at
most. A kit needs its row in `catalog/data/manifest.js` (slug, url, note,
licence label; `name` only when it differs from the slug);
`tools/importer/zet-catalogus.mjs` writes it when missing. Kits that share
style and source units go in a collection row there (`collection`, `kits`, and
`name` only when it differs from the collection id); see `P15` in §4.

## 3. Workfiles

`tools/importer/importeer.mjs` turns source models into workfiles and
`tools/importer/zet-catalogus.mjs` writes what the catalogue reads about
them, both from one config per pack:

    node tools/importer/importeer.mjs <kit>.json
    node tools/importer/zet-catalogus.mjs <kit>.json

`tools/importer/README.md` is the config reference: scale, source colour to
band, textures, and a row per model with its kind, materials and flags.
Render the reference assets of each kind before choosing (`P06`).

Judge every model on three things before it goes in, and fix what is off:

- **Style brief**: `docs/style_brief.md`, S1–S6.
- **Style guide**: `docs/asset_style_guide.md` and the `kind-rules` printout.
- **Catalogue**: render it next to the current models of its kind, at the same
  scale and from the same angle. Compare pose, size, thickness, detail, colour
  and gradient.

## 4. Scale

- **`P09`** — Scaling a kit or pack starts with one factor for all of it,
  with `tools/import/scale.mjs`; models may take their own factor after that.
  `taaleiland.schaal` records each model's factor. No root node carries a
  scale (`R04`).
- **`P15`** — Kits of one style whose source packs share units form a
  collection: a `catalog/data/manifest.js` row with `collection` (slug) and
  `kits`, plus `name` when it differs from the slug. Its kits start from one
  scale factor where their source units allow, and keep their own folders,
  model ids and manifest rows.

Check the kit against the catalogue on the curves page
(`catalog/app/size-curves.html`) and with `node lint/size.mjs`, which reports
a kit far off the middle of its kinds' ranges.

## 5. Building parts on the grid

The sizes a finished part must have are the style guide's `P10` and `T13`.
How a kit gets there:

- Each kit with walls or floors takes one width and one height factor for
  its building parts, on top of the kit factor: the height factor makes its
  doorway and window walls 1.0 high, the width factor makes its plain wall
  the nearest tile width. A kit without walls takes its floor tile and one
  factor.
- The factors are in `lint/grid.json`, set with `scale.mjs --by <width
  factor>`, then `stretch.mjs --y <height factor / width factor>`. The kit's
  ladders, catwalks, decks, docks, railings and chimneys take them too,
  ladders the height factor alone.
- A part within 20% of the grid steps is stretched onto them with
  `tools/import/stretch.mjs`, and tagged with its `grid` value (`T13`).
- Door openings are brought to size with `tools/import/door-open.mjs`; a
  loose door that fits the opening is stretched to match (`--door`).
- Floor slabs are set with `tools/import/floor-slab.mjs`.

## 6. Source colours

- **`P11`–`P14`** — Source colours: 2, keep 2 (`P11`); 3–4, may drop 1
  (`P12`); 5, may drop 2 (`P13`); 6 or more, keep at least 3 (`P14`).

Two source colours on one band is a bug, not a style choice, except where
they colour like parts of one material, such as planks of the same wood: those
share one band and differ in tone (`S6`), and count as one source colour. Which band a
material may take: the `kind-rules` printout.

## 7. Tags, variants, check

`.claude/skills/catalog-assets/SKILL.md` §4 (tags), §5 (variants), §6
(rebuild, look, check) and §7 (working a lint error).

Names follow `docs/names.md`: run `node lint/names.mjs` after the rebuild and fix
what it finds with `node tools/names/rename.mjs`.

## 8. Review

Every import ends with a review page (`.claude/skills/review`) before the PR
is merged, with all imported models on it. Give each item the source model as
`before`, turned to the same pose as the workfile, and put every miss against
the brief, the guide or the kind's peers in `why`.

## 9. Lessons from the Mint.gg pack

What went wrong and what fixed it, in the Mint.gg sessions of 18–22 December
2026. Context, not rules.

**Picking models.** Nearly every model is one melted shell with its details
painted on. What makes one hard, by how often it cost a fix round:

- colour borders that run across triangles instead of along edges
- painted shadows and glints, which get taken for parts
- lumpy round parts (wheels, cords, hubs) and broken bits inside
- details that exist only as paint: faces, windows, patterns
- thin leaves, cords and blades
- pink, purple, bright red, bright green or black, which the colormap lacks

Score 1 is one colour, 2 a few clean borders, 3 some cuts by hand, 4 many
painted details or thin parts, 5 a rebuild. The pull-along duck and the hand fan
were picked as easy and ended as a 5: judge from close-ups, not from a thumb.

**Colour.**

- Cut from the source glb in the zip. The TBD previews store their numbers
  differently, and `kleurvlakken.py` stops on them.
- `kleurvlakken.py` smeared the tractor's colours. One colour per triangle, plus
  exact cuts (plane, disc, arc) where the border should be straight or round,
  came out clean.
- Give painted shadow the colour of the part it lies on. Carry it over as tone
  (`baked`) where the shape needs it, such as eye sockets.
- Cleaning up stray flecks also wipes small real parts (banana tips, claws,
  eyes). Name those parts first.
- Cuts add triangles and slivers. Snapping them to nearby corners helps; too
  wide a snap made faces overlap and flicker.

**Shape.**

- Recolouring does not fix a lumpy wheel, cord or pleat. Rebuild that part from
  clean shapes and keep the rest.
- Thicken thin parts a little at a time: too much turned the banana peel inside
  out and made the fan too deep.

**Looking.** The PO zooms in on a phone. Compare source and result in close-up
from the front, back and below, above all at eyes, beaks, feet, stems and where
two parts meet.

**Rebuilding the lists.**

- Run `npm ci` first; `build-lists.mjs` stops without it.
- `build-lists.mjs` takes 5 to 10 minutes and empties folders in lp-sources
  before refilling them. Run it once, in the background, without a short time
  limit, and judge the diff only when it is done.
- It also deletes TBD copies of models already in the catalogue. Check the
  lp-sources diff before committing there.
- `backfaces.mjs --kit` drops outdated entries of all other kits. Run it without
  `--kit`.
- Do not run two importers at once: they clash on the texture cache.
- glb-lint and renders of copies need `Textures/colormap.png` next to them.
- When main has moved on, merge `tags.json` by content and rebuild the generated
  files instead of merging them.
