---
name: catalog-extract
description: Read a catalogue extract — the JSON the browser stages with tag edits, colour marks and free-text notes per model. Covers reading a mark, finding the part of the geometry it means, applying the tag edits, and reporting back what a colour mark would take. Use when handed a taalei-extract-*.json, asked to work through the feedback left on the catalogue page, or asked what a marked colour, wrong band or note on a catalogue model refers to.
---

# Working through a catalogue extract

`docs/asset_style_guide.md` decides materials, colours and sizes. This skill is about finding the geometry a mark
refers to, which the bible does not cover.

Canon binds every step: ask before reading earlier commits or PRs (C12), and
no new code comments (C06).

A tag edit is applied. A colour mark is diagnosed first, then applied with
`tools/import/recolour.mjs`, which moves a band, or the part of it on named
parts, to another cell and keeps the gradient.

Without a file, read the shared list with `node tools/feedback/feedback.mjs list`:
the same sections, plus `read` (the time to pass to `done`) and `alreadyMet`
(edits and marks the catalogue already meets, left out of the sections). A file
can still carry ones already done: `alreadyMet` tells only about the shared
list, so compare a file against `catalog/build/catalog.json` first.

After the change is merged, close what was handled:

    node tools/feedback/feedback.mjs done --met
    node tools/feedback/feedback.mjs done --read=<read> <kit/model | full key> ...

The second closes everything on a model, or one item by its key
(`flag|<id>`, `comment|<id>`, `colour|<id>|<hex>`, `tag|<id>|<tag>`). A flag, a comment and
a `partial` mark never close by themselves. What changed after `read` stays open.

## 1. A band is not a part

This is the whole job. A mark names a band; a note names a part. One band
spans unrelated parts — a drum's chestnut is the barrel *and* the stand, a
shield's camel is the long bands *and* the pegs *and* the plank cut faces.

So the order is always: **find the part, then talk about the band.** Never
describe a band as if it were one part. Check what else that band carries
first.

## 2. Read the extract

- `tags` — `add`/`remove` per tag, applied to `catalog/data/tags.json`.
- `colours` — per model, keyed by the hex the panel shows: `wrong`, `partial`,
  `add`. `partial` means part of that band is wrong, so the band as a whole is
  never the answer.
- `comments` — one note per model. These carry the real instruction; the marks
  only say where to look.
- `views` — per commented model, the angle the panel was showing when the note
  was written, taken from the last camera the reader drove rather than wherever
  the panel's auto-rotate had spun to. `view` and `fov` go straight to
  `render.mjs --views` and `--fov`. Render a note's own view before reading the
  note: it is the angle the problem was visible from, and iso often hides it.

  `zoom` is against the framing the panel chose, so above about 1.3 the note is
  about a detail rather than the whole model. It is not `--fit`: the panel
  frames the bounding sphere and render.mjs frames the silhouette, and the gap
  between the two depends on the model and the angle — on a snowman seen from
  above it is nearly a third. Set `--fit` by eye from the first render.

- `judge` — the verdicts of the Judge page: per model `verdict` (`ok`, `fix`, `later`; for models
  outside the catalogue `add`, `style`, `duplicate`, `later`), the `reasons` picked with a fix, and its
  lint findings at the time. The same verdicts can come as text pasted in chat.

Notes are terse and often typo'd. `iso` is "in plaats van" — *instead of*.
Map the hexes to band names from the lane table in `lint/materials.json`.

## 3. Find the part

    node tools/renders/render.mjs <dir> --out <out> --band <col,row> --views iso,back --sheet --sheet-only

Keeps one cell coloured and greys every other. This is the fastest way to see
what a band actually covers. Do it for every marked band before deciding
anything.

    node tools/renders/render.mjs <file>.glb --out <out> --isolate --parts 8 --sheet-only

One tile per part, each fitted to its own bounds, so a model that names no
parts is split by welding its shells on shared vertex positions. Add
`--lock-scale` to keep the tiles size-comparable.

Parts can also live in their own mesh node. Check before assuming a model is
one mesh:

    node -e 'import("./catalog/tools/glb.mjs").then(({readGlb})=>{
      const g=readGlb("kits/workfiles/<kit>/<model>.glb");
      console.log(g.json.meshes.map(m=>m.name));})'

## 4. Report what the mark costs

Say which parts carry the marked band and which of them should keep their
colour. A band that carries only the marked part is a clean swap. A band that
also carries something that reads correctly moves only on the marked parts:

    node tools/import/recolour.mjs --list --want 32 <file>.glb
    node tools/import/recolour.mjs --from <band> --to <band> --parts <n> --want 32 <file>.glb

`--list` numbers the parts; `render.mjs --isolate` tiles them in its own order,
so take the number from `--list` and check it on a copy first. A mark with no
`add` names no target: ask. After a recolour, run `palette.mjs` — a material
tag that only held through the old band now fails.

`P11`–`P14` in the import skill: a pack's source colours have to survive the import.
Two source colours on one band is a bug, not a style choice (except like parts of one material, such as planks of the same wood: `S6` in `docs/style_brief.md`), so say so rather
than proposing a band that hides it.

## 5. Tags follow the geometry## 7. Tags follow the geometry

After a tag edit, run the lints and let them name what no longer fits:

    node lint/palette.mjs        # a material whose band is not on the model
    node lint/mat.mjs            # a kind that demands a subtype

A tag an extract adds can leave a finding with no geometry to satisfy it — a
`textile-rope` tag on a bag with no tie is a modelling request. Report it rather than
bending the tag.

Widening a palette in `lint/materials.json` is catalogue-wide. Count what else
it clears before proposing it, and say so.

## 6. Check before pushing## 9. Check before pushing

Rebuild and lint as `catalog-assets` §6 says. Compare every count against the
branch point, not against zero — the catalogue carries findings that are not
yours. Then render the changed models and look, and put at least one beside
catalogue siblings at locked scale, with the render command in that section.

## Gotchas

- Magenta in a render is geometry, not UVs: coincident coplanar faces
  z-fighting, or a backface. Confirm with `--modes faceorient`.
- `#ffffff` is not a band. `kits/colormap.png` has no white cell; the white in
  the palette panel comes from untextured material base colours. A mark on it
  cannot be read as a band — ask what was meant.
- No rule measures baked shading, so nothing stops a flattening that
  removes it. Judge it by eye.
- A view angle matters. `--views 205/45` — from behind, off to one side and
  looking down — shows horizontal beams and top faces that iso and front both
  hide.
