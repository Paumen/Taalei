---
name: triage
description: Decide, part by part, what is wrong with a catalogue model's level of detail and which fix fits, before any fix runs. Use first whenever a model is flagged dense (tpu), thin (G27), or too detailed or too coarse by the PO, and before running detail or lod.
---

# Triage

## Goal

Pick the right fix for each part of a model before changing anything. One
fix for a whole model goes wrong: the same cut that makes a bookcase read
better makes a blanket a dull hard block. What right looks like is in
`docs/style_brief.md`.

## Steps

1. **Where are the triangles?** `node tools/edit/shape/slim.mjs parts <glb>`
   (`--mesh` on models of several meshes). Identical parts are grouped
   (`10× 60`). Take the parts that carry most of the triangles. For a thin flag, take the part
   `tools/thin/walls.mjs <glb>` names.
2. **Look at each one.** `keep` it into a scratch file with `slim.mjs edit`
   and render it in `pbr` and `claywire` from two views. Label it by what you
   see, not by its numbers.
3. **Label and route** each part:

   | Label | Looks like | Fix |
   | --- | --- | --- |
   | Copies | books, bars, rivets, matches, round tops | detail: fewer, drop the small ones |
   | Soft surface | blanket, cushion, curved leg, carving | detail: rebuild by hand, same shape with fewer triangles, or keep |
   | Hard part, too many sides | turned post, knob, many-sided ring | detail: `lathe`, swap shape |
   | Thin | paper sheet, hairline strand | lod: thicken |
   | Makes the type or character | lettering on a sign, carving on antique furniture, wear and chips on a plain object | keep; cut elsewhere |
   | Too coarse or too thick | sail as a slab, cord as a stick, crate of six flat panels | lod: thin out, restore detail |

4. **Plan per model**: a table of part, triangles, label and fix. One model
   can take several fixes (container: copies on top, hard body below).
5. **Order**: copies and hard parts first, then soft surfaces, then thin
   parts, since cutting can make or remove thin parts.

## Examples

- sofa-b, armchair: soft cushions and body. Same shape with fewer triangles,
  3688 → 1570 and 2596 → 1244, look unchanged. Kept.
- bed-double, bed-single: posts were already lean; the triangles sat in the
  blanket, pillows and carved crest. Those got fewer triangles, posts left. Kept.
- wardrobe-short: four curved gold legs (252 each), fewer triangles with the
  curve kept. Kept.
- bookcase-full: 39 books (60 each) are copies. Fewer books, not smoother
  books.
