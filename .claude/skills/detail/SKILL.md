---
name: detail
description: Normalize the level of detail of catalogue models — cut triangles on dense models by dropping minor detail, thinning repeats and swapping dense round parts for simple shapes, so they match the style brief and get lighter, without losing what makes them distinctive. Use after triage, when asked to reduce tris, lower tpu, simplify dense models, or bring a kit's detail in line with the catalogue.
---

# Normalizing level of detail

Goal: models match `docs/style_brief.md` (`S1`–`S3`, `S5`) and carry fewer
triangles, never at the cost of what makes a model read as its kind and type.
Proportions, thickness and size are `stylize`'s.

## 1. Before the round

1. Run the `triage` skill: it gives each part its fix, and lists what every fix
   keeps.
2. Read the learnings once: `node tools/review/review.mjs brief --review detail`.
   Copy what was ★, avoid what was ✕✕. They don't say what a model needs: judge
   each by how it looks now.
3. Take the lint baselines (`catalog-assets`).

## 2. Cut

Only these four methods, unless the PO asks for more:

1. **Drop minor detail**: rivets, screws, pins, clips, decals, small feet, knobs
   on the back, lettering that doesn't make the type. Leave no hole.
2. **Thin out repeats**: fewer buttons, wheels, vents, bars, rings, shoes on a
   rack. A coin tray with 4 columns instead of 5 is still a coin tray. Ask
   whether it still reads as "covered in sprinkles" or "a spiral binding", not
   what share was cut.
3. **Swap shapes**: a dense tube, sphere or cone becomes a plain one; turned
   legs, knobs and collars may too. A net, basket or grille gets bigger holes in
   the same regular pattern. A swapped part keeps its colour, size and place,
   and gets no thinner than the original's thinnest tube or the `G27` floor
   (`node lint/kind-rules.mjs <kind>`).
4. **Rebuild a soft surface by hand** (cushion, blanket, curved leg): same
   shape, fewer triangles, every cut picked by you, not a tool (C20). If it
   doesn't come out as good, leave the part alone.

There is no target number: judge each model next to its original and its peers.

### The tool

`node tools/edit/shape/slim.mjs edit <glb> '<ops>' --out <glb>` does 1 to 3 by
part id; without arguments it prints every op. What the help doesn't say:

- A swapped shape fits the part's oriented box. Check its axis (`axis`, `flip`,
  `up`), and scale slivers down, since a box around a sliver is fatter.
- `lathe` skips parts whose rings are uneven or partial.
- A turned part that sits tight inside a round neighbour pokes through it when
  only one of them loses sides: lathe both or neither.

## 3. Check each model

- Render original and result in `pbr` and `claywire` from two angles or more,
  and in `faceorient`; new magenta or red is a defect.
- `node lint/glb-lint.mjs <file> --only-problems` shows nothing new.

## 4. Rebuild and review

1. Rebuild and lint (`catalog-assets`): no new errors. Watch `G27` on new strips
   and `palette` on lost colour accents.
2. Put every changed model on a `review` page titled `Detail: …` and apply the
   verdicts.
3. When the same lesson shows up across several models and reviews, write it
   into §2 in general terms.
