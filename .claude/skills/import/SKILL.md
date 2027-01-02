---
name: import
description: Bring a source pack into the catalogue at thr right catalog style. Turn models into workfiles with the importer, check each model against the style brief, style guide and its kind in the catalogue, set the kit's scale and building grid, and end with a review page. Use when asked to add or import models.
---

## 1. Read style brief. 

See `docs/style_brief.md` for style brief.

## 2. Assign kind to models.

ASIGNING THE RIGHT KIND TAG IS KEY. Later rules and guides depend strongly on it. Follow `docs/kinds.md` §3 to assign it. 

## 3. Kind context

a. Render model peers if same kind to see style. 
b. Fetch kind rules and lints via `node lint/kind-rules.mjs <kind>`.
c. Fetch kind stats like colors used, gradients used, median, median sizes, etc. etc.via `node lint/kind-rules.mjs <kind>` (sizes, materials) and `node tools/edit/colour/kind-colours.mjs show <catalogue model of that kind>` (colours, light to dark) tool. If tool has few kinds it also shows kind peers or parent models seperately. 

## 3. Assign materials. 

ASIGNING THE RIGHT materials IS KEY. Later rules and guides depend strongly on it. Follow `docs/asset_style_guide.md` §4 to assigns them. 

## 4. Assign other tags 

small/big 
plural 
comp 
tba/anim
grid
architecture style 
etc

## 5. Bring into catalog style 

Recolor to shared map, resize to catalog scale, adjusst proportions, shading, amount if detail, shapes, etc. 

## 6. Review of it meets style brief and style guide.

## 7. Rename where necessary 

## 8. Group variants

For how to seeel `docs/asset_style_guide.md` §7 

## 9. Lints 

Run lints and fix warning and errors. This is only for catching most severe violations, it passing alone never means style is also right.

## 10. Review 

End with a `review` page before the PR is merged, with all imported models on
   it. Give each the source model as `before`, turned to the workfile's pose, and
   put every miss against the brief, the guide or the kind's peers in `why`.
