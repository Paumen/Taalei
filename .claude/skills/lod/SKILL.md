---
name: lod
description: Fix catalogue models whose parts are too thin or fiddly, or that are too coarse, so each reads as the thing it represents at the catalogue's level of detail. Use after triage, when asked to fix thin parts (G27), fiddly, too thick, too chunky or too simplified models.
---

# Level of detail

Goal: every model sits at the level of detail of `docs/style_brief.md` and still
reads as the thing it represents. A broom with dozens of hairline bristles is
wrong; a broom that is a stick with a blunt block is wrong too.

Level of detail is how a model looks, never a number. Thickness and `tpu` only
point at candidates.

The order: prepare, quick pass by script, careful pass for what is left, fresh
check, review.

## 1. Prepare

1. Run the `triage` skill: it picks the models, gives each part its fix, and
   lists what every fix keeps. Dense parts go to `detail`.
2. Read the learnings once: `node tools/review/review.mjs brief --review lod`.
   They don't say what a model needs: judge each by how it looks now.
3. Look at the style examples once: the
   [LoD example set](https://claude.ai/artifact/QG6bTDZxYCKLpXp5tM8yTG), with
   glbs in `examples/` next to this file. `examples/LIST.txt` says which version
   of each is right, and why.
4. Take the lint baselines (`catalog-assets`).

Coarse models skip the quick pass: go to §3.

## 2. Quick pass: thin models, by script

1. Route: `node tools/thin/triage.mjs [ids] [--kit k] --out triage.json` sorts
   the `G27` models into hidden, tool or careful.
2. Fix: `node tools/thin/quickpass.mjs triage.json --out <dir>` tries the
   scripted fixes on hidden and tool models and keeps the first that passes its
   gates (`--help` lists both). It aims at 0.005; `--aim kind` made plates and
   hands too heavy. Nothing touches `kits/workfiles` yet.
3. Check: give the sheets in `<dir>/checker.md` to the fresh checker (§4) in one
   go. Hidden drops change nothing visible and need no check.
4. Apply: `node tools/thin/quickpass.mjs apply <dir>/report.json <ids>` for the
   hidden drops and those judged `ok` and same or better. The rest goes to the
   careful pass with the checker's words.

## 3. Careful pass: everything else

For models routed careful (blades and points, lettering, strings, a last PO
verdict that wasn't keep), those the quick pass didn't settle, and coarse ones.

One `general-purpose` sub agent (not a fork) for the whole batch. Its brief
holds all it needs, so it rereads nothing. Per model:

- the model, its problem, and the checker's or PO's words; a PO verdict and
  comment in this round is the task
- what the quick pass tried and why it failed
- the fix and tool to use (below), and what every fix keeps (`triage`)
- the style brief rules (`S1`–`S6`) the fix touches, copied in

It makes the fix, renders once, and answers with what it changed and the paths
of its before and after glbs.

### Fixes for too thin or fiddly

- **Move the hidden side**: try `tools/thin/thicken.mjs --back` first. Many thin
  walls are a plate, pip or label sunk into a body, or a hidden inner copy of a
  surface; nothing visible changes.
- **Thicken**: `thicken.mjs` on only the thin part, toward the kind's `thin.min`
  and no further (`S4b`). Use a lower wall, never under the `G27` floor, only
  when the model stops reading as itself at the target; its review item gets a
  `warn` naming it. The modes don't see a tip, opening or neighbour close by:
  `--sheet` bends tips, `--flat` can lose the outline, `--inward` fills hollows,
  the default and `--local` grow into openings. Near such a spot grow fewer faces
  (`--parts`, `--local`), one side (`--away`, `--inward`), keep slots open
  (`--open <w>`), hold points inside another part (`--hidden`), or rebuild.
- **Fewer, thicker repeats**: with `slim.mjs` (`detail` §2). A matchbox from 11
  to 6 matches was kept; a comb from 20 to 10 teeth was sent back, because the
  teeth became blocks.
- **Drop** a fiddly part that doesn't make the type (`detail` §2).
- **Rebuild the part** as a clean closed solid on its own outline, when patching
  keeps failing. `tools/thin/clean.mjs cap` closes open ends. Screw threads as
  plain rings and wires four times too thick were sent back.
- **Scale up** the whole model, only when all of it is thin:
  `tools/edit/shape/resize.mjs scale`.

### Fixes for too coarse

- **Thin out**: shrink a swollen part toward its peers, around its middle or
  from one side. By hand: `thicken.mjs` only grows.
- **Take it back**: when an earlier round made a part too thick, take that part
  from the source or from the version before that round (C12, C19).
- **Restore detail**: bring back a lost point, opening, groove or repeat, or add
  sides to a faceted round part. From the source, with `slim.mjs` op `add`, or by
  hand; `lathe` only cuts sides.
- **Rebuild from the source shape** at catalogue thickness, when a part was
  simplified into a block.
- **Too chunky because of its size**: `stylize` §2, not here.

Other fixes and new tools are allowed. When a tool misbehaves, note it and make
the fix another way.

## 4. Fresh check

The agent that fixes a model misses obvious faults in it, so
`.claude/agents/fresh-checker.md` looks at every visible change. Skip only
changes too small to see, such as 5.9 to 6.1 mm.

Give it only the model name, its kind, the text of `docs/style_brief.md`, and:

    node tools/renders/render.mjs <before> <after> --lock-scale --sheet --views front,left,top,iso --out <out>
    node tools/thin/closeup.mjs <before> <after> <out.png>

Never tell it what changed, why, or any number. `<dir>/checker.md` of the quick
pass already holds all this.

What to do with its verdict:

| Verdict | Next |
| --- | --- |
| `wrong`, or `worse` | one retry, all retries of the round in one sub agent. It names what was wrong and changes the approach, not a setting. Fails again: onto the review page with what was tried |
| `unsure`, or a style call that could go either way | review page |
| `ok` and not worse | done; no card needed beyond the sample |

No long effort loops: a few extra cards cost the PO less than a long effort that
ends in a reject. The one-retry limit is for the checker; a PO retry always gets
another try.

When a whole fix type keeps failing, find out why and give the PO options (a
better tool, a change to this skill, a decision), each with what it costs.

## 5. Rebuild and review

1. Rebuild and lint once (`catalog-assets`) and fix new findings.
2. Put the models that need a look on a `review` page titled `LoD: …`, each with
   what changed, how, and what was tried, plus a sample of the clean ones without
   a `why`, to learn which fixes can pass unreviewed.
3. Apply the verdicts. Only PO verdicts count as learning. An Undo without a
   comment says only that this change went back: read no reason into it.
4. When the same lesson shows up across several models and reviews, write it
   into this skill in general terms.

## When fixing isn't the answer

When fixes and retries miss the goal, or it is clear early on, one of these may
fit better:

- another kind, or `specials-set`
- a tag that brings other rules: `plural`, `scale-big`, `scale-small`, `comp`
- a new kind, a looser limit or a change to a lint: on a review page of its own
- rejecting the model: the PO's call

Put it on the review page as a `proposal`. Show a fix attempt with it, even one
you think failed, unless that clearly wastes effort: it shows why you propose
it, and the PO may like what you call failed.
