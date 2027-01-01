---
name: catalog-extract
description: Read a catalogue extract — the JSON the browser stages with tag edits, colour marks and free-text notes per model. Covers reading a mark, finding the part of the geometry it means, applying the tag edits, and reporting back what a colour mark would take. Use when handed a taalei-extract-*.json, asked to work through the feedback left on the catalogue page, or asked what a marked colour, wrong band or note on a catalogue model refers to.
---

# Working through a catalogue extract

**A band is not a part.** A mark names a band; a note names a part. One band
spans unrelated parts: a drum's chestnut is the barrel *and* the stand. So always
find the part first, then talk about the band.

## 1. Get the feedback

Without a file: `node tools/feedback/feedback.mjs list` prints the shared list.
Keep its `read` time for §7. `alreadyMet` lists edits the catalogue already
meets; they are left out of the sections.

With a file: compare it with `catalog/build/catalog.json` first, since it can
carry edits already done.

## 2. Read it

- `tags`: `add`/`remove` per tag.
- `colours`: per model, keyed by the hex the panel shows. `wrong` is the whole
  band, `partial` a part of it (so never move the whole band), `add` a band the
  model should carry. `lint/materials.json` gives the band names.
- `comments`: one note per model, the real instruction; the marks only say where
  to look. Notes are terse and often typo'd. `iso` in a Dutch note is "in plaats
  van", *instead of*.
- `views`: per commented model, the angle it was seen from. Render that first:
  `view` and `fov` go straight to `render.mjs --views` and `--fov`. A `zoom`
  above about 1.3 means the note is about a detail; set `--fit` by eye, as `zoom`
  is not the same measure.
- `flags`: models marked as off, without a reason. Look for what is wrong, and
  ask when you can't see it.
- `judge` (files only): verdicts of the Judge page. In the catalogue `ok`, `fix`
  with its `reasons`, `later`; outside it `add`, `style`, `duplicate`, `later`.
  The same can come as text in chat.

## 3. Find the part

What a marked band covers; do this for every one before deciding anything:

    node tools/renders/render.mjs <file.glb> --out <out> --band <col,row> --views iso,back,205/45 --sheet --sheet-only

`205/45`, from behind and above, shows beams and top faces that iso and front
hide. Then one tile per part (add `--lock-scale` to compare their sizes):

    node tools/renders/render.mjs <file.glb> --out <out> --isolate --parts 8 --sheet-only

- Magenta is geometry, not colour: two faces in one plane, or a back face.
  Confirm with `--modes faceorient`.
- `#ffffff` is not a band: it comes from a material without a texture. Ask what
  was meant.

## 4. Fix the colours

A band that carries only the marked part is a clean swap. A band that also
carries something that reads right moves only on the marked parts:

    node tools/edit/colour/recolour.mjs --list --want 32 <file.glb>
    node tools/edit/colour/recolour.mjs --from <band> --to <band> --parts <n> --want 32 <file.glb>

- Take the part numbers from `--list`, not from the `--isolate` tiles, and try
  them on a copy first.
- A mark with no `add` names no target: ask, unless the note says it.
- A mark can show that an import merged two source colours (the style guide's
  `P11`): say so rather than proposing a band that hides it.
- Widening a palette in `lint/materials.json` is catalogue-wide: count what else
  it clears, and propose it.

## 5. Apply the tags

Write the edits to `catalog/data/tags.json` (`catalog-assets` §1). A tag the
geometry doesn't back, such as `textile-rope` on a bag with no tie, is a request
to model it: report it rather than bending the tag.

## 6. Rebuild and check

Rebuild, look and lint (`catalog-assets` §4). `catalog.mjs palette` names a material that
only held through the old band, `catalog.mjs mat` a kind that wants a subtype. Judge by eye
that the baked shading is still there; no lint does.

Report per mark: which parts carry the band, what moved, what you left and why.

## 7. Close the feedback, after the merge

    node tools/feedback/feedback.mjs done --met
    node tools/feedback/feedback.mjs done --read=<read> <kit/model | full key> ...

The first closes what the catalogue now meets. Flags, comments and `partial`
marks never close by themselves: the second closes everything on a model, or one
item by its key (`flag|<id>`, `comment|<id>`, `colour|<id>|<hex>`,
`tag|<id>|<tag>`). What changed after `read` stays open.
