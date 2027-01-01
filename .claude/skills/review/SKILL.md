---
name: review
description: Put doubtful model changes to the PO as a before/after review page and apply the verdicts. Use whenever a task changes models or tags in ways a person should judge (recolours, rescales, retags, shape or geometry edits, lint fixes decided per case), when asked to show doubtful changes for review, or when handed review verdicts.
---

# Review of doubtful changes

Any task that decides per model hands its doubtful changes to the PO this way,
before the PR is merged. The tool is `tools/review/review.mjs`; without
arguments it prints the list format and every option.

With only one or two doubtful models, skip the page: show their before/after
renders in chat and ask for a verdict there.

Handed verdicts? Go to §4.

## 1. Calibrate

`node tools/review/review.mjs brief` reads every past verdict and advises which
change types to send in full, since the PO often undoes them. Follow it. Learn
from the ★ and ✕✕ changes it lists. `--review <text>` limits it to one flow.

## 2. List

Write a list JSON in the scratchpad: `title`, `base` (the commit before the
changes), and per item:

- `model`, `group` (the kind, or a heading)
- `change`: what was done, a short clause
- `why`: why you doubt it, a short clause; leave it out when you don't
- `proposal`: a proposal for the PO (another kind, a tag), with or without a
  change to the model
- `warn`: a heads-up the PO must not miss, such as a fallback to a lower limit
- `before`: a glb to show as before when there is none at `base`, such as the
  source of an imported model

Put every doubtful change in, not a sample, plus the other visible changes of
the task. Leave out models already given a verdict. Order doesn't matter, and
the tool sets each card's risk itself.

A rule, limit, new-kind or lint proposal goes on a page of its own, never with
other changes.

Give each round its own `title` (`… round 2`): verdicts are stored and read by it.

## 3. Build and publish

    node tools/review/review.mjs build <list.json> --out <scratchpad>/review

Open the page once and look at it. Every review of every flow goes on the one
artifact in `tools/review/artifact.json`, so the PO keeps one link:

1. `get_artifact` for the live version.
2. `publish_files` with that slug and `base_version`, `<out>/review.html` as
   `index.html`.
3. `read_declaration`: `db` must still be declared, or no verdict is saved.
4. Link it in the PR and tell the PO.

## 4. Verdicts

When the PO says the review is done:

1. Read collection `verdicts` on the review artifact with the artifact db tools
   (`db_list`, or `ArtifactData`), all pages, and save the docs as JSON in the
   scratchpad. Verdicts given in chat: save them as lines of
   `kit/name: verdict — comment`.
2. Apply them. The collection holds every round; `--review` takes this one:

       node tools/review/review.mjs apply <verdicts> --review "<title>"

   With chat lines, also give `--base <commit>`.
3. Do the work left, which `apply` prints:

   | Page | Verdict | Model and tags | Work left for you |
   |---|---|---|---|
   | Keep | `keep` | stay | a kept proposal: do it |
   | Keep + comment | `keepbut` | stay | the follow-up in the comment |
   | Try again | `retry` | put back | a new attempt, per the comment |
   | Undo | `revert` | put back | none |
   | Relax rule | `relax` | put back | loosen or except the rule in `lint/*.json`, then make the change again |
   | Other, or only a comment | `other` | stay | what the comment says |
   | flags or pins, no verdict | `later` | stay | none, it stays open |

   Pins are numbered spots on the after pictures: front or back, x and y from the
   top left.
4. A put-back file loses later fixes to it too, such as a glb-lint repair: make
   those again.
5. Rebuild and lint (`catalog-assets`).
6. Put the retried models in the next round. Run `brief` again: when it asks for
   a follow-up, add the changes of this task most like the undone ones, without
   waiting to be asked.
