---
name: import
description: Bring a source pack into the catalogue in the right catalogue style. Turn models into workfiles with the importer, check each model against the style brief, style guide and its kind in the catalogue, set the kit's scale and building grid, and end with a review page. Use when asked to add or import models.
---

Follow below steps. Don't skip steps or change sequence without asking. 

## 1. Read style brief

See `docs/style_brief.md` for the style brief.

## 2. Assign kind to models

ASSIGNING THE RIGHT KIND TAG IS KEY. Later rules and guides depend strongly on it. Follow `docs/kinds.md` §3 to assign it.

## 3. Kind context

a. Render model peers of the same kind to see the style.
b. Fetch kind rules and lints via `node lint/kind-rules.mjs <kind>`.
c. Fetch kind stats like colours used, gradients used, median sizes, etc. via `node tools/kinds/stats.mjs <kind>`. If the kind has few models, it also shows its parent and the kinds beside it separately.

## 4. Assign materials

ASSIGNING THE RIGHT MATERIALS IS KEY. Later rules and guides depend strongly on them. Follow `docs/asset_style_guide.md` §4 to assign them.

## 5. Assign other tags

- small/big
- plural
- comp
- tba/anim
- grid
- architecture style
- etc.

## 6. Bring into catalogue style

### 6a. Abstraction, proportions, detail

Adjust proportions, shading, amount of detail, shapes, etc. to meet style brief and fit catalog peer style Models should not stand out compared to their kind peers regarding catalog style.

Do this before recolor and scaling because those might be different or not be fully needed (eg part removed) depending on outcome. 

### 6b. Recolor

First decide the colour of each part yourself, from its material and the kind stats. The source colour is not a reason to keep it, unless it belongs to the thing.

Then run `import.mjs` and `add-to-catalog.mjs` (see `tools/import/README.md`). After importing, recolour the parts that are still wrong, then look at a render beside its peers.

### 6c. 
Resize to catalogue scale.

## 7. Check for common sense errors

Look at each model up close, from the front, back and below. It has to follow real-world physics and work like the real object. Fix errors the source already had too.

- Floating or loose bits: every part touches what holds it.
- Molten bits: parts that melt into each other or sink into another part.
- Things in the wrong place, like hinges: on the side the door turns on, with the handle on the other side.
- Stacked items: each one rests on the one below, without gaps, overlap or toppling over.
- Closed things that should be open, and open things that should be closed.

## 8. Review if it meets style brief and style guide

## 9. Rename where necessary

## 10. Group variants

For how to, see `docs/asset_style_guide.md` §7.

## 11. Lints

Run lints and fix warnings and errors. This is only for catching the most severe violations; passing alone never means the style is also right.

## 12. Review

End with a `review` page before the PR is merged, with all imported models on it. Give each the source model as `before`, turned to the workfile's pose, and put every miss against the brief, the guide or the kind's peers in `why`.
