---
name: detail
description: Normalize the level of detail of catalogue models — cut triangles on dense models by dropping minor detail, thinning repeats and swapping dense round parts for simple shapes, so they match the style brief and get lighter, without losing what makes them distinctive. Use after triage, when asked to reduce tris, lower tpu, simplify dense models, or bring a kit's detail in line with the catalogue.
---

# Normalizing level of detail

Goal: models match `docs/style_brief.md` (`S1`–`S3`, `S5`) and carry fewer triangles
and bytes. Both at once where possible; never at the cost of what makes a
model read as its kind and its type within the kind.

`stylize` shares the goal of a coherent look but works on proportions,
thickness and size; this skill works on detail. `catalog-assets` §6 is the
rebuild, `review` the PO's verdicts.

## 1. Find candidates

- **Dense overall:** sort `catalog/build/catalog.json` on `tpu` or `tris`, or
  run `node lint/tpu.mjs` for models over their kind's budget.
- **Dense for their kind:** within kinds whose models share a specific shape,
  form and size (apple, book, cleaver, human skull, axe; not
  ship, mammal, computer, toy,
  audio, instrument, phone), compare each model's `tpu` with the kind median.
  Leave out `actor`, `specials-set`, and models tagged `plural` or `comp`.
- **Look for clusters:** outliers often share a kit (styloo, m3-base, quat),
  which points at one modelling habit to treat the same way.
- **Many-sided round parts:** `node lint/sides.mjs [ids]`.
- **Detailed but not dense:** a model with many small parts can be a
  candidate even at an average or low `tpu`.
- **Hidden triangles:** a dense model may hide content on purpose (gold in a
  chest, food in a fridge, flowers in a coffin). Render it in `xray` mode;
  leave deliberate hidden content alone.

## 2. Methods

Only these four, unless the PO asks for more:

1. **Drop minor detail:** small feet on furniture and appliances, text and
   lettering, screws, knobs on the back, clips, decals.
2. **Thin out repeats:** fewer buttons, wheels, vents, bars, rings, shoes on
   a rack. A coin tray with 4 columns instead of 5 is still a coin tray.
3. **Swap shapes:** a dense tube, sphere or cone part becomes a plain one; a
   fine net becomes one with bigger holes.
4. **Rebuild a soft surface by hand** (cushion, blanket, curved leg): same
   shape, fewer triangles, every cut picked by you, not a tool (C20). If it
   doesn't come out as good, leave the part alone.

## 3. Level of detail to aim for

There is no fixed number for most of this; judge each model by how it looks
against the style brief, next to its original and its peers, and lean on the
learnings (§6).

- Keep the core shape and the **distinctive** features, including those that
  make a model a special type within its kind: inlaid gems on a warhammer,
  numbers on a dartboard, twisted cake candles, a glowing bulb in a lamp.
  Losing them is a revert even when the kind still reads.
- Wear, notches and chips on a plain object are character, not minor detail
  (`S2`).
- A repeat's count matters in proportion to how much it is the look. Ask
  whether the result still reads as "covered in sprinkles" or "a spiral
  binding", not what share was cut: the same cut can be too much on one
  model and too little on another.
- Round parts get enough sides to stay round at catalogue scale, about 10 with
  smooth shading (`S5`), and no more than their peers use; thin shafts need fewer than wide rims or balls.
- Nets, baskets and grilles keep a regular pattern; bigger holes are fine.
- A swapped part keeps its colour, size and placement; small colour accents
  (steel hubs, amber bulbs) must survive, or `palette` fails.
- A swapped part keeps its shading: many parts run a light-to-dark gradient
  across their colour cell, and a part in one flat tone looks wrong next to
  its shaded neighbours. Compare in `pbr`, not only in clay.
- Small hardware goes freely: rivets, bolts, screws, pins and feet under a
  model. Turned legs, knobs and collars may become plain shapes. A handle or
  pull keeps what makes it graspable; a flat plate is not a pull. Open loops (buckles, tabs, rings)
  stay open and rounded; a solid block is not a buckle.
- A seam, ridge or groove that marks a type (the band round a frag grenade)
  stays, even on a body that could become a plain sphere.
- A swapped part never goes thinner than the original's thinnest tube and never under
  the `G27` floor (`node lint/kind-rules.mjs <kind>`).

## 4. Tool

`node tools/detail/slim.mjs` (no arguments prints help) works on a one-mesh
workfile by parts, a part being a shell of welded triangles:

- `parts <glb>` lists the parts with ids, triangles, size, centre and colour,
  grouping identical ones; `--all` lists every group and every id.
- `edit <glb> '<ops>' --out <glb>` applies `keep`, `drop`, `replace`
  (`cyl`, `cone`, `sphere`, `box`), `add` and `net`, then re-grounds and
  re-centres the model in world space if it was before. `replace` and `add`
  carry the part's colour gradient over to the new shape. `lathe` rebuilds a
  turned part (full rings round one axis) with fewer sides, keeping its
  outline and caps; it skips parts whose rings are uneven or partial.
  A turned part that sits tight inside an untouched round neighbour shrinks
  between corners and lets the neighbour poke through: lathe both or neither.

To see what a part is, `keep` it into a scratch file and render that.
Swapped shapes fit the part's oriented box: check the axis (`axis`, `flip`,
`up`), and scale slivers down, since a box around a sliver is fatter.

## 5. Process

1. Per model: render the original and the result in `pbr` and `claywire`
   from two angles or more, and in `faceorient`; new magenta is a defect.
   `node lint/glb-lint.mjs <file> --only-problems` shows nothing new.
2. Colour variants that share geometry get identical edits.
3. Rebuild (`catalog-assets` §6), run its lints and `golden`, and
   compare with the baselines: no new errors, including `G27` thin sticks
   from new strips and `palette` from lost colour accents.
4. Put every changed model on a `review` page titled `Detail: …`, easy-to-see
   changes first, and apply the verdicts.

## 6. Calibrate

Before a round, read the learnings once:

    node tools/review/review.mjs brief --review detail

It gives how often each change type was kept or undone and the latest ★ and
✕✕ changes. Copy what was ★, avoid what was ✕✕. It is not for looking up what
was done to a model before: judge each model by how it looks now. When the
same lesson shows up across several models and reviews, write it into §3 in
general terms.
