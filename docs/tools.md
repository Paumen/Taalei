# Tools

What each lint, page and shared part library does. Read the section your task touches.
Most tools print their use with `--help`; a few ignore it and just run, so look for it in the file first.

## Lints

They read `catalog/build/catalog.json` unless marked glb, so run `node catalog/tools/build-catalog.mjs` first after model changes.
Run as `node lint/<name>.mjs`; `[ids]` means it takes model ids. PR: checked on every PR by `.github/workflows/golden.yml`.

| lint | checks | read from | fix or set with |
|---|---|---|---|
| `golden` | the golden rules `R01`–`R12` (style guide §1); PR | glb | |
| `names [ids]` | names against `docs/names.md`; PR | files | `tools/names/rename.mjs` |
| `colours [ids]` | every colour on 6% or more of the surface belongs to one of the model's materials; PR | glb | `tools/import/recolour.mjs` |
| `hardware [ids]` | fitted knobs, handles, dials, levers, bars, rings and buttons still have the shape of their piece; PR | glb | `tools/hardware/fit.mjs` |
| `measures [row ids]` | the rows of `lint/measures.json` | | |
| `size` | size per kind, kit sizes | | `tools/import/scale.mjs` |
| `tpu` | tri budget | | |
| `mat` | kind → materials | | |
| `palette` | material colours | | |
| `bands` | kind colours | | |
| `tags` | special reasons, grid tag against size, one kind per material or recolour group | | |
| `backface` | back faces, from `catalog/build/backfaces.json`, made by `node catalog/tools/backfaces.mjs` | | `tools/import/backface-fix.mjs` |
| `sides [ids]` | round loops over 32 sides | glb | |
| `surface [ids]` | seat, mattress and table top heights per kind | glb | `tools/import/leg-stretch.mjs` |
| `ceramic [ids]` | ceramic pots shaded by facing, within their band range | glb | `tools/import/ceramic-shade.mjs` |
| `glass` | see-through glass: part name and one shared material | glb | `tools/import/see-through.mjs` |
| `glow` | tag `special-emissive` and the `glow` material go together, and the glow is not one flat tone | glb | `tools/import/glow.mjs` |
| `flat [ids]` | a model with no gradient in any colour | glb | `tools/import/v-profile.mjs` |
| `twine [ids]` | rope models are in the twine band and its stripes show | glb | `tools/import/twine-uv.mjs` |

Two that are not catalogue lints:

- `node lint/kind-rules.mjs <kind | kit/model> [tags]` prints every rule for one kind, with its peers.
- `node lint/glb-lint.mjs <files or dir> [--only-problems] [--json out.json]` checks glb files for glTF validity, geometry, z-fighting, shading and house rules. Needs `npm install` first.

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

## Scenes

`scenes/` holds scenes made of workfiles. `scenes/<name>/layout.json` (floor rows, wall patterns, zones of placed models) builds into `scenes/<name>/<name>.glb` with `node tools/scenes/build.mjs scenes/<name>/layout.json`, which also lists items that overlap or leave the room. `scenes/view.html?s=<name>` shows it.

- The glb holds copies of the workfiles: rebuild a scene after changing a workfile it uses.
- A model tagged `mounted` hangs or is fixed above the floor: give it a `y` in the layout.
