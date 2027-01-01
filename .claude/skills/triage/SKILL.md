---
name: triage
description: Find models whose level of detail is off and decide, part by part, what is wrong and which fix fits, before any fix runs. Use first whenever a model is flagged dense (tpu), thin (G27), or too detailed or too coarse by the PO, and before running detail or lod.
---

# Triage

One fix for a whole model goes wrong: the cut that makes a bookcase read
better makes a blanket a dull hard block. So diagnose each part first. What
right looks like is in `docs/style_brief.md`. `detail` cuts triangles; `lod`
fixes parts that are too thin or too coarse.

## 1. Find models

Take the ones the PO names. Otherwise these point at candidates; the render
decides.

- **Dense**: `node lint/catalog.mjs tpu` lists models over their kind's budget. In
  kinds whose models share one shape and size (apple, book, axe; not ship,
  mammal, toy), also compare each model's `tpu` with the kind median in
  `catalog/build/catalog.json`. Leave out `actor` kinds, `specials-set`, and
  models tagged `plural` or `comp`.
- **Many-sided round parts**: `node lint/sides.mjs [ids]`, over 32 sides only.
- **Many small parts** at a normal `tpu`.
- **Thin**: `node lint/catalog.mjs G27`.
- **Coarse**: low `tpu` for the kind, thick or chunky next to peers of the same
  type, or changed by an earlier stylize, thicken or slim round.
- **Clusters**: outliers often share a kit, so one modelling habit and one
  treatment.

## 2. Check the kind

On a render, does the kind fit the model? A statue filed as a plinth has other
peers and looser limits as a sculpture. If its detail is normal there, propose
the kind change (`review`) instead of a fix.

## 3. Look at each part

1. `node tools/edit/shape/slim.mjs parts <glb>` lists the parts, identical ones
   grouped (`10× 60`). Add `--mesh` on models of several meshes. Take the parts
   that carry most of the triangles. For a thin flag, take the part that
   `node tools/thin/walls.mjs <glb>` names; `--draw <out.png>` shows it in red.
2. `keep` each into a scratch file with `slim.mjs edit` and render it in `pbr`
   and `claywire` from two views. Label it by what you see, not by its numbers.
3. Render a dense model in `xray` too. Content hidden on purpose (gold in a
   chest, food in a fridge, flowers in a coffin) stays.

## 4. Label and route

| Label | Looks like | Fix |
| --- | --- | --- |
| Copies | books, bars, rivets, matches, round tops | detail: fewer, drop the small ones |
| Soft surface | blanket, cushion, curved leg, carving | detail: rebuild by hand, same shape with fewer triangles, or keep |
| Hard part, too many sides | turned post, knob, many-sided ring | detail: `lathe`, swap shape |
| Thin | paper sheet, hairline strand, wire hand | lod: thicken, or fewer and thicker |
| Makes the type or character | lettering on a sign, carving on antique furniture, wear and chips on a plain object | keep; cut elsewhere |
| Too coarse or too thick | sail as a slab, cord as a stick, blunt arrowhead, closed muzzle, crate of six flat panels | lod: thin out, restore detail |

Write a table per model: part, triangles, label, fix. One model can take
several fixes. Do copies and hard parts first, then soft surfaces, then thin
parts, since cutting can make or remove thin parts.

## What every fix keeps

The model must read at once as the thing it represents: a pen, not a pencil or
a pointy stick. It doesn't have to stay as it was.

- **Type**: what sets it apart within its kind (gems on a warhammer, numbers on
  a dartboard, a twisted candle, a glowing bulb, the band round a frag grenade).
  Losing it is wrong even when the kind still reads.
- **A finer type stays finer**: an antique wardrobe with carving and gold pulls
  needs a minimum thickness, but may stay thinner than its plain peers.
- **Points** stay sharp and straight; a knife still looks sharp.
- **Round** stays round: not wobbly, faceted or oval. About 10 sides with smooth
  shading, no more than peers use; a thin shaft needs fewer than a wide rim.
- **Openings** stay open: muzzles, holes, slots, chain links, gaps between
  teeth, buckles, tabs and rings. A solid block is not a buckle.
- **Parts stay apart**: none pokes through or covers its neighbour.
- **Strands** still read as strands: teeth stay pins, a cord is not a tube.
- **Handles** stay graspable; a flat plate is not a pull.
- **Colour**: small accents survive (steel hubs, amber bulbs), and each part
  keeps its light-to-dark gradient. Compare in `pbr`, not only in clay.
- **Ties**: colour variants, other variants and modular pieces that must still
  fit change along with the model.
