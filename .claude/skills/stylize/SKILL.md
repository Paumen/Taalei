---
name: stylize
description: Restyle a kit whose models are true to real-world size and proportion toward the style brief — small things bigger, big things smaller, long parts shorter, thin parts a bit thicker, still recognisable. Use when asked to stylize a kit or kind, make models chunkier, or bring a realistic kit in line with the catalogue's proportions.
---

# Stylizing a kit

Goal: the kit reads like the rest of the catalogue. Sizes move toward each
kind's catalogue median, and shapes move into the target band of
`docs/style_brief.md` (`S4`, `S5`), not past it: a part already in the band is
left alone.

The tools in `tools/stylize/` are a first pass for plain models of one mesh.
Look at every model after it: many need another move or a hand-made one, and
some need none.

## Rules the PO holds to

- Recognisable first. No broken or "frankenstein" looks, no lumps, no seams.
- Round stays round and square stays square: scale those parts evenly. Only
  straight runs may change length. Curves and bends of the source stay.
- Parts are judged against each other: blade to grip, head to haft, barrel to
  stock. Long parts get shorter than the source's ratio, main features keep
  their size or grow (`S4a`); other ratios stay the source's.
- A thin part may not end thinner, relative to the model, than it started. A
  part past the target (a cord like a stick, a sail like a slab) gets thinner
  (`S4b`).
- Sharp things get less inflation and keep crisp edges (`S5b`). Tines, slots,
  holes, gaps and joints stay open.
- A finer type in a kind (an antique wardrobe among plain ones) gets a minimum
  thickness, not the kind's average.

## 1. Set up the batch

1. List the batch's models and kinds from `catalog/build/catalog.json`.
2. Copy the originals to a scratch folder with a `Textures` link to the kit's
   `Textures`.
3. Take the lint baselines (`catalog-assets`).
4. Look at the originals and at each kind's catalogue peers.
5. Write `batch.json`; `node tools/stylize/stylize.mjs --help` and
   `inflate.mjs --help` give every key. Name the batch's kits in `kits`, and in
   `dropKits` kits that skew a kind, such as a weapon pack at real-world size.

Held items (weapons, tools, cutlery, drinkware, glass bottles) should only be
resized. The tools no longer recognise them by their current kind names, so name
each one in `keep`, `noStick` and `noFlat`, and give it `inflate` 0.

## 2. Size

Pick per model, not per kit, how its longest side is set:

| Mode | Use for |
|---|---|
| kind (default) | Kinds with 3+ catalogue peers whose members are one sort of thing (doors, signs, cones) |
| mixed (`mixedKinds`) | Kinds that hold different things (building parts, railings, pipes, fauna): halfway between kind median and curve |
| curve | Small parts filed in a kind of big things (door handle, newel cap), and items the kind median would blow up (bells, horns, sticks) |
| refs | Items with same-named models in other kits (piano, dice, sledgehammer) |
| parent | Pieces of another model (pizza slice, forked tongue): scale with it |

- A kind's `longest` and `high` limits clamp the result. Put a model in
  `noClamp` when those limits are for something else: a door handle in a kind
  clamped to door height, a tealight under a candle kind.
- Furniture with a `G33` height gets its surface set to that height after the
  resize, with `tools/edit/shape/resize.mjs legs`. Don't use `heightKinds`: it
  aims at the kind's median.

## 3. Shape

`node tools/stylize/stylize.mjs <batch.json> [names]` resizes and makes these
moves, chosen from the proportions:

| Move | Good for | Wrong for |
|---|---|---|
| stick: over 4× as tall as wide gets thicker, keeps its length | posts, columns, spindles, pens | flat lattices and panels, whose pattern stretches (`noStick`) |
| squeeze: taller than wide gets shorter in its straight runs | bottles, glasses, doors, signs, pillars, chimneys | frames, posters, trellises, anything whose aspect ratio is its identity (`keep`) |
| flat: thickens toward the kind's thickness | boards, plates, trays, slices, paving, lily pads | panels already thick enough (`noFlat`); bowls get deeper with it |
| depth: only for models named in `depth` | flat symbols, to 0.3 of the longest side; thin line art (snowflake, wifi), to 0.15 | |

Then `node tools/stylize/inflate.mjs <batch.json> [names]` makes models fuller
and softer. Use it only on models that still look thin or hard:

| k | Use for |
|---|---|
| 0.03 | A plain model that needs it |
| 0.02 | Sharp or thin-edged: saw blades, can lips, glasses, tins, cones, tiles, spikes |
| 0.01 | Holes, lattices, grates, spokes, tines, wires, rails, ladders, seams, fine detail |
| 0 | Thick and soft enough already, or where even 0.01 fuses gaps: picket gates, brick arches, ring stacks |

`inflateUv` inflates one material only, such as the brass of a candle holder
while the wax and wick keep their shape. Thickening an open shell (a key hole, a
button) shows its hollow back: leave it, or close it first.

## 4. By hand

Measure each part against the source (head, haft, blade, grip, body as ratios),
name the ones that are off, and fix those per part. One factor for the whole
model fails.

- **Hafted tools and weapons** (axes, hammers, knives, swords, brushes, rakes):
  treat grip and head as two zones; the width profile shows where the head
  starts. A long haft gets shorter and a bit thicker but still looks slim. A
  short grip (knife, sword) may get longer toward its peers' share. Heads keep
  their size or grow, evenly. Blades widen evenly, never toward the tip.
- **Pencils and pens**: thicken only the straight body, scale tip and end
  evenly. Whole-body thickening makes a crayon; a pen clip that grows with the
  body reads as a marker.
- **Fine features that must read** (fishhook barb, dart flights): enlarge only
  that feature, 1.3–1.8×, blended into the curve on both sides.
- **Wire and mesh** (mesh bin, whisk, spring): rebuild with fewer, thicker,
  round wires. Inflated one-sided strips look broken from behind. Keep a
  spring's path and thicken only its wire.
- **Thin furniture** (boards, legs, slats, shelves): thicken each part on its
  own toward the kind's peers, and move hardware out with the surface it sits on
  instead of scaling it.
- **Thin parts after shrinking** (cannon axles, ladder rungs): thicken those to
  the minimum. If that makes the model a mess (a tangled phone cord, a keyboard),
  revert it and report the finding.
- **Modular parts** (doors, bricks, wall panels, rails): size them by the kind
  and check they still fit each other.
- **Pose**: keep the source's, unless the catalogue's peers lie differently
  (pencils upright, a scroll flat). Never turn a model sideways to squeeze it.
- **When two patch rounds on one part failed**, build that part new from plain
  boxes, prisms and cylinders in the peers' proportions, with the source's
  features, colours and size. The rest of the model stays.

## 5. Check each model

1. Render before and after side by side: each original as `<name>.0.glb` and
   each result as `<name>.1.glb` in one folder with a `Textures` link, at most
   14 pairs per run:
   `node tools/renders/render.mjs <dir> --out <out> --views iso --sheet-only --sheet-cols 4`.
2. Compare the outline with the source from iso, front and side, and render each
   model from four sides at full tile size: stray slivers and parts poking
   through often only show there.
3. Compare a `faceorient` render of both: new red areas are flipped faces.
4. Fix what shows at review size first. A clean-up nobody can see is no fix.

## 6. Rebuild and review

1. Copy the results into `kits/workfiles/<kit>`, then rebuild, look and lint
   (`catalog-assets`). `tpu` rises whenever a model shrinks with the same
   triangles: report it.
2. End with a `review` page. A retry starts from the last round: change only
   what was rejected.

The tools don't update the scale a model records, so resize these models later
with `resize.mjs scale --by`, not `--to`.
