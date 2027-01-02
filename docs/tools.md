# Tools

What each lint, page and shared part library does. Read the section your task touches.
Most tools print their use with `--help`; a few ignore it and just run, so look for it in the file first.

## Lints

They read `catalog/build/catalog.json`, those marked glb the model files too, so run `node catalog/tools/build-catalog.mjs` first after model changes.
Run as `node lint/<name>.mjs`; `[ids]` means it takes model ids. PR: checked on every PR by `.github/workflows/golden.yml`.

| lint | checks | read from | fix or set with |
|---|---|---|---|
| `golden` | the golden rules `R01`–`R12` (style guide §1); PR | glb | |
| `names [ids]` | names against `docs/names.md`; PR | files | `tools/names/rename.mjs` |
| `colours [ids]` | every colour on 6% or more of the surface belongs to one of the model's materials; PR | glb | `tools/edit/colour/recolour.mjs` |
| `hardware [ids]` | fitted knobs, handles, dials, levers, bars, rings and buttons still have the shape of their piece; PR | glb | `tools/hardware/fit.mjs` |
| `catalog [checks] [row ids] [ids]` | the limits per kind; one or more of the checks below, all without one | | |
| `catalog size` | size per kind, kit sizes | | `tools/edit/shape/resize.mjs scale` |
| `catalog tpu` | tri budget | | |
| `catalog mat` | kind → materials | | |
| `catalog palette` | material colours | | |
| `catalog bands` | kind colours | | |
| `catalog measures` | the rows of `lint/measures.json`; `catalog G27` runs one row | | |
| `catalog backface` | back faces, from `catalog/build/backfaces.json`, made by `node catalog/tools/backfaces.mjs` | | `tools/edit/shape/backface-fix.mjs` |
| `tags` | special reasons, grid tag against size, one kind per material or recolour group | | |
| `sides [ids]` | round loops over 32 sides | glb | |
| `surface [ids]` | seat, mattress and table top heights per kind | glb | `tools/edit/shape/resize.mjs legs` |
| `ceramic [ids]` | ceramic pots shaded by facing, within their band range | glb | `tools/edit/material/ceramic-shade.mjs` |
| `glass [ids]` | see-through glass: part name and one shared material | glb | `tools/edit/material/see-through.mjs` |
| `glow [ids]` | tag `special-emissive` and the `glow` material go together, and the glow is not one flat tone | glb | `tools/edit/material/glow.mjs` |
| `flat [ids]` | a model with no gradient in any colour | glb | `tools/edit/colour/v-profile.mjs` |
| `twine [ids]` | rope models are in the twine band and its stripes show | glb | `tools/edit/material/twine-uv.mjs` |

Three that are not catalogue lints:

- `node lint/kind-rules.mjs <kind | kit/model> [tags]` prints every rule for one kind, with its peers.
- `node tools/kinds/stats.mjs <kind> [--skip <kit>]` prints what the models of a kind look like: sizes, triangles, colours, gradients, materials and tags; for a kind with few models also its parent and the kinds beside it.
- `node lint/glb-lint.mjs <files or dir> [--only-problems] [--json out.json]` checks glb files for glTF validity, geometry, z-fighting, shading and house rules. Needs `npm install` first.

## Editing models

Tools that change a workfile, one folder per thing they are tied to. They write in place, except `thinout`, `slim edit` and `tools/thin/clean`, which take an output file. Run as `node tools/edit/<folder>/<name>.mjs`; `--help` gives the options.
A blank cell means any. Kinds are from `lint/kinds.json`, materials and colours from `lint/materials.json`; rules are in the style guide, `S` items in `docs/style_brief.md`.

One tool or two:

- The same job done another way is an option of the tool that does it, not a new tool.
- A different job is its own tool, even if the code looks alike.
- A job for one kind or material gets its own tool only if a setting on the general tool can't do it.

### One kind: `tools/edit/kind`

| tool | does | kind | material | colour | rules and style |
|---|---|---|---|---|---|
| `door-open` | widens and raises a door opening, the wall keeps its size | `building-part-wall-doorway`, `-door` | | | `P10` |
| `floor-slab` | sets the thickness of a floor tile | `building-part-floor` | | | `P10` |
| `roof-tone` | one band and gradient per roof type | `building-part-roof`, whole buildings | by `--type` | sienna, chestnut, taupe, tan, nickel | §5.5, `S6` |
| `step-tone` | each stone step its own tone | `building-part-stairs` | stone | taupe | `S6` |
| `flora-shade` | gradient of plants, mushrooms, dead wood, palms | `nature-flora`, `nature-remains-deadwood` | | moss, hunter, bark, tan | §5.5, `S6` |
| `thinout` | thins the wall, stem or floor of a cup, glass or tray from the inside | `container-kitchenware-drinkware`, `-serving` | | | `G34`, `S4b` |

### One material: `tools/edit/material`

| tool | does | kind | material | colour | rules and style |
|---|---|---|---|---|---|
| `plank-tone` | each plank or log its own tone; see the plank skill | | wood | tan, camel, chestnut | `S6` |
| `end-grain` | growth rings on cut log ends and stump tops; `--style plain` redraws detailed ends as a few plain light and dark rings | | wood | tan, or `--band` | `S6` |
| `masonry-shade` | shades stone by facing, height, recess and shadow; `--style tone` gives each flat face one tone and keeps lighter and darker stones apart | | stone | taupe, taupe-dark | `S6` |
| `ceramic-shade` | shades pots by facing | `container-vessel-pot` | ceramic | ivory, terracotta, sienna | §5.5, lint `ceramic` |
| `twine-uv` | lays the rope stripes along rope parts | | textile-rope | twine | lint `twine` |
| `glass-uv` | one soft stripe over each glass piece | | glass | glass | `S6` |
| `see-through` | makes glass a see-through part of its own | kinds with `seethrough` | glass-transparent | transparent | `G36`, §4.2, lint `glass` |
| `glow` | gives the parts that give light the glow material | | special-emissive | amber | §4.3, lint `glow` |

### Colour: `tools/edit/colour`

| tool | does | kind | material | colour | rules and style |
|---|---|---|---|---|---|
| `recolour` | moves a band, or part of it, to another band; the gradient carries over; `--list` shows parts and bands | | | from, to | `S6`, lint `colours` |
| `kind-colours show`, `match` | sets bands and shades against the other models of the kind; `match` moves the shades there | | | any but glass, twine | `I05`, `S6` |
| `even-colour faces` | one shade per flat face: light and dark triangles side by side | | | any, or `--band` | `S5b` |
| `even-colour range` | pulls too light or too dark corners into part of the band: dark streaks on a light body | | | `--band` | `S5b` |
| `even-colour gradient` | one even gradient over a band: two flat tones meeting in a hard line | | | `--band` | `S5b` |
| `face-bands` | evens triangles that should read as one surface, from the source; needs `../lp-sources`, often changes nothing | | | | `R03` |
| `fold-material` | folds a stray material into the colormap | | | `--to` | `R06`, `R09` |
| `v-profile` | light-to-dark gradient per piece by height | rocks, buildings and their parts, fences, vehicles, fish | | | §5.5, lint `flat` |
| `part-shade` | light-to-dark gradient per part, keeps the detail of the source | trees | | | §5.5 |

### Shape: `tools/edit/shape`

| tool | does | kind | material | colour | rules and style |
|---|---|---|---|---|---|
| `resize scale` | resizes the whole model; without options it builds a root scale into the geometry | | | | `R04`, `R01`, lint `catalog size` |
| `resize stretch` | stretches along x, y or z | building parts on the grid | | | `P10`, `T13` |
| `resize legs` | moves a seat or top up or down without resizing it | `householdfurnishing-furniture` | | | `G33`, lint `surface` |
| `upright` | turns, grounds and centres | | | | `G05`, `G06` |
| `autosmooth <degrees>` | smooth shading below the angle: 60 makes faceted round bodies read round, 30 keeps hard edges crisp | | | | `G01`, `S5b` |
| `flip-diagonals` | turns spiky diagonals on flat quads, no look change | | | | |
| `close-under` | caps holes that face down | | | | `G28` |
| `backface-fix` | flips, caps and backs faces seen from behind; often makes slivers worse, so check the render | | | | `G28`, lint `catalog backface` |
| `slim` | cuts triangles by dropping, thinning or swapping parts; see the detail skill | | | | `S2`, `S3`, lint `catalog tpu` |

### Thin and chunky

| tool | does | rules and style |
|---|---|---|
| `tools/thin/triage`, `quickpass` | sort thin models by fix, then try the scripted fixes | `G27`, `S4b` |
| `tools/thin/walls` | lists the thin parts, or draws them with `--draw` | `G27` |
| `tools/thin/thicken` | makes thin parts thicker | `G27`, `S4b` |
| `tools/thin/clean hidden`, `cap`, `tidy` | drops unseen faces, closes holes, puts a model back on its floor with fresh normals | `G27` |
| `tools/thin/closeup` | draws every spot that moved between two versions, before and after | |
| `tools/stylize/inflate`, `stylize` | chunkier, thicker, resized by batch file; see the stylize skill | `S4`, `S4a`, `S4b` |

## Catalogue pages

In `catalog/app`, built from `catalog/build`:

- Catalog: every model as a thumb and in 3d.
- TBD, NPC, Reject: models outside the catalogue. NPC holds characters and animals (`catalog/data/npc.json`); Reject holds models turned down for style or as a duplicate, with a reason each (`catalog/data/rejects.json`).
- `judge.html`: models one at a time (OK, Fix with reasons, Later), with a copy button for the verdicts. Takes `?tab=lint|flagged`, `?source=tbd|reject|npc`, `?kit=`, `?ids=` and `?list=<name in catalog/data/lists>`.
- `limits.html`: kinds with at least three models from two kits in a to-scale line-up, without scale-tagged models, to pick the measure (longest or height) and its min and max. Kept in the browser, exported as JSON.
- `size-curves.html`: kit size curves, built by `catalog/tools/size-curves.mjs`. `scale-*.html`: models compared to scale, per group.
- `overview.html`: Info page with kits, models per artist and top-level kind, and the kind tree.
- `characters.html`, `parts.html`: see Characters.

Flags, comments, tag edits and colour marks made on the Catalog and Judge pages stay in the browser and, once a GitHub key is connected there, in issue #1475. `node tools/feedback/feedback.mjs list` reads the open ones, `done` closes them. The page hides tag edits and colour marks the catalogue already meets. Handling them is the catalog-extract skill.

## Hardware

Knobs, handles, bars, levers and rings in wood, steel, gold and iron are catalogue models in `kits/workfiles/taalei-kit` (kind `specials-shared`), designed in the configurator artifact https://claude.ai/artifact/Ec6uQ6MB1mPynwVh3XNYjd and exported from it as glb. The train headlight (`train-headlight`) comes from `ken-train/locomotive-1`. A fitted model names its pieces and their spots in its own file (asset extras `hardware`).

- New model: `node tools/hardware/find.mjs kit/model` finds and fits its hardware.
- Switch a piece: `node tools/hardware/fit.mjs --swap=wood-knob=gold-knob <kit/model | all>`.
- After changing a piece glb: `node tools/hardware/fit.mjs all`.
- Corrections per model (none, piece swaps, keep): `tools/hardware/overrides.json`.

## Animations

Animation and skinned shape data that two or more animated workfiles share is stored once in `kits/anims`: one .bin per group of models that move the same nodes, joined when they hold the same data, named in `tools/anims/names.json`. The workfiles point to it. `node tools/anims/share.mjs` rebuilds it.

- Smoke columns (`Smoke_*` nodes) all use one chimney or one funnel rig. After adding or changing smoke, run `node tools/anims/smoke.mjs`, then `share.mjs`.
- In code, `readGlb` and `parseGlb` (with a path) pull that data in, `writeGlb` points a workfile back at it, and `copyGlb` copies a model outside `kits/workfiles` whole.

## Characters

`kits/parts` is the character parts library, outside the catalogue: every character in `kay-adventurers` and `taalei-kit` split into parts per slot (face, eyes, torso, arms, legs, …), deduplicated, with recolours linked and a plain base set. `kits/parts/parts.json` lists parts, users, catalogue wearables and the plain preset.

- Rebuild with `node tools/chars/parts.mjs`; it checks that every character is fully covered by its parts.
- Part names (look words, never character names) and merges of look-alike parts: `tools/chars/names.json`.
- Face paints (slot `paint`) come from `tools/chars/paints/*.svg`. `tools/chars/paint.mjs`, run by `parts.mjs`, clips each onto the skin of every face shape: one glb per shape, listed under `fits`.
- `characters.html` puts a character together from parts (recipe as JSON); `parts.html` shows every part per slot.
