---
name: sheepdog
description: Round up the strays of random catalogue kinds, or families of related kinds — sub agents render each kind on sheets, fix glitchy triangles, off colours, odd shapes and thickness against the catalogue style and the kind's peers, and update tags, autonomously; every run ends with a review page whose verdicts revert and calibrate. Use when asked to run sheepdog, to make kinds coherent, or to apply sheepdog review verdicts.
---

# Sheepdog

One run: pick kinds, one sub agent per kind fixes its models, record, rebuild,
push, and end with a review (`.claude/skills/review`) of the run's changes. A
second, short run applies the PO's verdicts.

The tool is `tools/sheepdog/sheepdog.mjs` (`--help` lists every command). It
logs every picked kind in `tools/sheepdog/log.json`. A random pick takes kinds
no run has worked first, then those worked longest ago. Any run counts: single,
family, or a kind carried in another's group; `--kind` picks a kind on purpose.

`canon.md` binds: C06 (no new code comments), C08 (English), C12 (ask before
reading git history or past PRs). `docs/asset_style_guide.md` decides
materials, colours and sizes; `.claude/skills/catalog-assets/SKILL.md` §3–4
say how bands and tags work. The agents get both as reading. The
style is `docs/style_brief.md`, which the agents read too. The brief's check
question comes from `tools/stylecheck/prompt.md`: change it there and here
together.

## 1. Fix run

1. Branch from main. `npm install` once (glb-lint). Clone the sources if
   `../lp-sources` is missing, so `face-bands.mjs` can even glitchy triangles:

       git clone --depth 1 https://github.com/Paumen/lp-sources ../lp-sources

2. Take the calibration text for the briefs:

       node tools/sheepdog/sheepdog.mjs brief

3. Pick and render. Kinds with models from two or more kits; `--count` sets
   how many, `--kind` names kinds. Kinds over 50 models (`--max`) are skipped;
   kinds under 6 (`--min`) go along in their parent's or a sibling's group,
   never on their own.
   Sheets hold at most 12 models each in random order, kits mixed, every
   tile fitted to its own model.

       node tools/sheepdog/sheepdog.mjs pick

   It prints the run dir (`kits/.cache/sheepdog/<run>`) and writes `run.json`
   there: per kind its dir, dossier and sheets.

4. For every kind in `run.json`, spawn one sub agent (`general-purpose`,
   inherit the model, background) with `brief.md` from this folder, the
   placeholders filled: `{{kind}}`, `{{kinds}}` (the entry's `kinds`, comma
   separated), `{{dir}}`, `{{sheets}}` (the `sheet` path of each entry in `sheets`, one per line), `{{calibration}}`
   (the output of step 2).  Agents work only their own kind's workfiles and
   their own run dir, so they do not collide. Do not touch `tags.json` or run
   a rebuild while agents run.

5. When all agents are done:

       node tools/sheepdog/sheepdog.mjs record --run kits/.cache/sheepdog/<run>

   It applies the agents' tag edits, lints every changed file against its
   before-state and turns a new finding into doubt, and stores the changes in
   the log. An agent that wrote no `result.json` is reported and skipped;
   chase it before recording if its work is unfinished.

6. Rebuild per `catalog-assets` §6, every step except `build-lists`. Commit
   the workfiles, `tags.json`, the log and `catalog/build`; push; open the PR.

7. Review, per the review skill. Write the list and calibrate it:

       node tools/sheepdog/sheepdog.mjs review --out <scratchpad>/review-list.json
       node tools/review/review.mjs brief

   Doubted changes carry their `why`; tag-only changes not doubted stay
   off the page. Build it and publish it on the shared review artifact
   (review skill, §2); link it in the PR.

8. Report to the PO: the kinds, changes made and doubted per kind, the
   agents' notes (`notes` in the log) and the review link.

## Family run

`pick --family` works groups of related kinds instead of single kinds: a
parent kind and the kinds under it, such as `food-sweet` with its cane,
chocolate and icecream kinds. Groups hold at most `--max` models (100) and are
merged up from below `--min` (30) where they fit, and only groups of four or more kinds are drawn; a parent too big is split
into `<parent>~2`, `~3`, …. Families pick by the same history as single
kinds. Each agent's calibration
leaves out its own group's models: take it after `pick`, per group,

    node tools/sheepdog/sheepdog.mjs brief --run <run dir> --kind <group>

Everything else is the fix run: the agents judge across the group and may
move a model to another kind of it.

## 2. Verdict run

Read the review page's verdicts (review skill, §3), save them to the
scratchpad and:

    node tools/review/review.mjs apply <verdicts> --review "Sheepdog <run>"
    node tools/sheepdog/sheepdog.mjs verdicts --file <verdicts> --run <run>

Revert and retry put the model back as it was before its run, file and tags,
and log its open changes in that run `nok`; keep, keep but, relax and other log
`ok`; later stays open. Changes of other runs are left alone, so tag-only
changes that never went on a page stay unjudged. Do the work `apply` prints, then rebuild per
`catalog-assets` §6 except `build-lists`, commit and push on the same branch.

`brief` folds the verdicts into the next run's briefs: changes judged nok
tell the agents what not to do, doubted changes judged ok tell them where
less doubt is due. `stats` gives the counts.

## Gotchas

- `pick` refuses a kind with open doubts: review those first.
- Commit nothing until `record`. Agents lint and undo against `<dir>/src/`, the
  copies `pick` made, not git, so no approval prompt stops them.
- A model changed by an agent but not listed in its `result.json` is logged
  as a doubted `look` change, so nothing slips past the PO unseen.

- The run dir is under `kits/.cache`, gone with the container; the log holds
  what reverts need (the before blob is written into the git object store).
