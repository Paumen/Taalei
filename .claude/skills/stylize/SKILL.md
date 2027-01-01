---
name: stylize
description: Restyle a kit whose models are true to real-world size and proportion toward the style brief — small things bigger, big things smaller, long parts shorter, thin parts a bit thicker, still recognisable. Use when asked to stylize a kit or kind, make models chunkier, or bring a realistic kit in line with the catalogue's proportions.
---

# Stylizing a kit

Goal: the kit reads like the rest of the catalogue. Sizes move toward each
kind's catalogue median, and shapes move into the target band of
`docs/style_brief.md` (`S4`, `S5`), not past it: a part already in the band is
left alone. Read the brief and `docs/asset_style_guide.md` first; the lints
decide what is allowed. `catalog-assets` §6 is the rebuild.

The tools in `tools/stylize/` cover the common, generic part: resize, the
three proportion moves and inflation. Held items get the resize only.  They suit plain single-mesh models and
are a first pass, not the method. Look at every model after it; many need a
different move or a hand-made one, and some need none.

## Rules the PO holds to

- Recognisable first. No broken or "frankenstein" looks, no lumps, no seams.
- Round stays round and square stays square. Scale round and square parts
  evenly; only straight runs may change length.
- Smooth curves stay smooth.
- Bends and curves the source has stay; never straighten them.
- When fixing a stylized model, measure each part against the source first
  (head, haft, blade, grip, handle, body as ratios), name the parts that
  drifted beyond what `S4` asks, and fix those per part. One factor for the whole model fails.
- Parts are judged against each other: blade to grip, head to haft, barrel
  to stock. Long parts (haft, barrel) get shorter than the source's ratio,
  main features keep their size or grow (`S4a`); other ratios stay the
  source's.
- Fix what shows at review size first. A clean-up nobody can see is no fix.
- A retry starts from the last round: keep what was not rejected, change
  only what was.
- Before sending, compare the outline with the source from iso, front and
  side.
- A thin part may not end thinner, relative to the model, than it started. A
  part past the target (a cord like a stick, a sail like a slab) gets thinner
  (`S4b`).
- If only thickness differs between two tries and neither is too thin, take the
  thinner one (`S4b`).
- Sharp things get less inflation and keep crisp edges (`S5b`). Tines, slots, holes, gaps and joints stay
  open.



## 1. Batch

1. Branch from main. List the batch's models and kinds from
   `catalog/build/catalog.json`.
2. Copy the originals to a scratch folder with a `Textures` link to the
   kit's `Textures`, so they render and can be restored.
3. Take the lint baselines (`catalog-assets` §6), filtered to the batch's
   models.
4. Look at the originals and at each kind's catalogue peers before choosing
   settings. A finer type in a kind (an antique wardrobe with gold pulls
   among plain ones) gets a minimum thickness, not the kind's average.

## 2. Size

`stylize.mjs` sets each model's longest side by one of these. Pick per
model, not per kit.

| Mode | Use for |
|---|---|
| kind | Kinds with 3+ catalogue peers whose members are one sort of thing (doors, signs, cones) |
| mixed | Kinds that hold different things (building parts, railings, roof parts, pipes, fauna): halfway between kind median and curve |
| curve | Small parts filed in a kind of big things (door handle, newel cap, drain cover), and items the kind median would blow up (bells, horns, sticks) |
| refs | Items with same-named models in other kits (piano, guitar, dice, sledgehammer) |
| parent | Pieces of another model (pizza slice, apple slice, forked tongue): scale with it |

- Peers come only from other kits: name the batch's kits in `kits`. Put kits
  that skew a kind in `dropKits`, such as a weapon-only pack whose swords are
  real-world size.
- A kind's `longest` and `high` limits clamp the result. Put a model in
  `noClamp` when its kind's limits are for something else (a door handle in
  a kind clamped to door height). A tealight under a candle kind's `high.min`
  is the same case.
- Furniture with a `G33` height (tables, desks, counters, seats, beds) gets its
  surface set to that height after the resize, with
  `tools/import/leg-stretch.mjs`. What `G33` leaves out, such as floor beds,
  keeps its own height. Don't use `heightKinds`: it aims at the
  kind's median.
- Within a kind, sizes keep their order: `(length / batch median)^0.5`.

## 3. Shape

`stylize.mjs` makes one move per model, chosen from its proportions:

- **stick** (over 4× as tall as wide): thicker, straight runs keep length.
  Good for posts, columns, spindles, sticks, pens. It never shortens; a haft
  or barrel at real-world length is shortened by hand (`S4a`). Wrong for flat lattices
  and panels (`noStick`): it stretches their pattern.
- **squeeze** (taller than wide): straight runs shorten, never below their
  width. Good for bottles, glasses, doors, signs, pillars, chimneys. Wrong
  for frames, posters, trellises, tongues, and anything whose aspect ratio
  is its identity (`keep`).
- **flat**: thickens flat items toward the kind's catalogue thickness:
  boards, plates, trays, slices, paving, lily pads. Wrong for panels lying
  flat that are already thick enough (`noFlat`). Bowls get deeper with it.
- **depth**: for flat symbols, toward 0.3 of the longest side; thin line art
  (snowflake, wifi, reticle) only toward 0.15.

Then `inflate.mjs` pushes the surface out and scales back to size, only on
models that still look thin or hard after the move:

| k | Use for |
|---|---|
| 0.03 | Default for a model that needs it |
| 0.02 | Sharp or thin-edged: saw blades, can lips, glasses, tins, cones, tiles, spikes |
| 0.01 | Holes, lattices, grates, spokes, tines, wires, rails, ladders, trellises, seams, fine detail |
| 0 | Models already thick and soft enough; where even 0.01 fuses gaps or erases joints: picket gates, brick arches, ring stacks |

- The push is a share of the second-largest side. A share of the longest
  side balloons long thin things.
- Use `inflateUv` to inflate one material only, such as the brass of a candle
  holder while the wax and wick keep their shape.

## 4. Look, fix, check

1. Render before and after side by side: copy each original as
   `<name>.0.glb` and each result as `<name>.1.glb` into one folder with a
   `Textures` link, then run
   `node tools/renders/render.mjs <dir> --out <out> --views iso --sheet-only --sheet-cols 4`.
   Use at most 14 pairs per run.
2. Compare a `faceorient` render of both. New red areas are flipped faces;
   check whether the original already had them.
3. Copy into `kits/workfiles/<kit>`, then run `backfaces`, `build-catalog` and
   the lints. Diff against the baseline by the line text with numbers
   stripped.
4. Rebuild per `catalog-assets` §6 and render a locked-scale sheet beside
   catalogue peers.

## Gotchas

- `backfaces.mjs` caches by file. A "new" backface error can be an old one
  never measured: put the original back, rerun, and compare before blaming
  the change.
- `tpu` rises whenever a model shrinks with the same triangle count. Report
  it.
- Straight-run detection samples the surface. A squeeze factor can move a
  few percent between runs; models near the 4× stick limit can flip moves.
- `taaleiland.schaal` records the kit-wide factor only; per-model resizes are
  not recorded there.
- Thickening open shells (a key hole, a button) exposes their hollow backs.
  Leave them, or close them first.

## Hard cases and what worked

- **Hafted tools and weapons** (axes, hammers, knives, swords, brushes, rakes):
  treat grip and head as two zones. Find where the head starts from the
  width profile and turn the head to face front. A long haft gets shorter and
  a bit thicker but still looks slim (`S4a`, `S4b`). A short grip (knife,
  sword) may get longer toward the catalogue's grip-to-length share. Heads
  keep their size or grow, evenly. Blades widen evenly, never
  toward the tip. A uniform stick or squeeze ruins these. The tools don't
  do this.
- **Pencils and pens**: thicken only the straight body, and scale the tip and
  the end evenly. Whole-body thickening makes a crayon. A pen clip grows with
  the body and reads as a marker.
- **Orientation**: keep the original lie unless the catalogue's peers lie
  differently (pencils upright, a toothbrush flat with the bristles up, a
  scroll flat). Turning a model sideways to squeeze it is a common mistake.
- **Fine features that must read** (fishhook barb, dart flights): enlarge only
  that feature, blended smoothly into the curve on both sides, a little
  (1.3–1.8×). More looks broken.
- **Wire and mesh** (mesh bin, whisk, spring): rebuild with fewer, thicker,
  round wires. Inflating one-sided strips shows them broken from behind.
  Keep a spring's path and thicken only its wire.
- **Candles in holders**: inflate only the holder material; wax and wick keep
  their proportions.
- **Thin parts after shrinking** (cannon axles, ladder rungs, barrier bars):
  thicken those parts to the minimum. If that makes the
  model a mess (microwave handle, a tangled phone cord, a keyboard layout),
  revert it and report the old finding.
- **Modular parts** (doors, bricks, wall panels, rails): size them by the
  kind like the rest, and check they still fit each other.
- **Thin furniture** (boards, legs, slats, shelves): thicken each part on
  its own toward the kind's peers, and move hardware out with the surface it
  sits on rather than scaling it.
- **Rebuild a part when patching keeps failing.** When a part is retried
  twice and each round only patched the source mesh, build that part new
  instead: plain boxes, prisms and cylinders in the peers' proportions, with
  the source's features, colours and size kept. The rest of the model stays.
- Before sending, render each model from four sides at full tile size:
  stray slivers, uneven shapes and parts poking through often only show
  there.
