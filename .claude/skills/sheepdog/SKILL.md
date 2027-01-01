---
name: sheepdog
description: Round up the strays of random catalogue kinds, or families of related kinds — sub agents render each kind on sheets, fix glitchy triangles, off colours, odd shapes and thickness against the catalogue style and the kind's peers, and update tags, autonomously; every run ends with a review page whose verdicts revert and calibrate. Use when asked to run sheepdog, to make kinds coherent, or to apply sheepdog review verdicts.
---

# Sheepdog

One run: pick kinds, one sub agent per kind fixes its models, record, rebuild,
and end with a review. A second, short run applies the PO's verdicts.

The tool is `tools/sheepdog/sheepdog.mjs` (`--help` lists every command and how
it picks). It logs every run in `tools/sheepdog/log.json`.

## 1. Fix run

1. Start level with `origin/main`: the review compares against it. Then:

       npm ci
       git clone --depth 1 https://github.com/Paumen/lp-sources ../lp-sources

2. Pick and render:

       node tools/sheepdog/sheepdog.mjs pick

   Without options it draws 6 kinds with models from two or more kits, those never
   worked first. `--count` sets how many, `--kind` names them. `--family` draws
   groups of related kinds (a parent and the kinds under it) instead; the agents
   then judge across the group and may move a model to another kind of it.

   It writes `kits/.cache/sheepdog/<run>/run.json`: per kind its dir, dossier and
   sheets. It refuses a kind with open doubts: review those first.

3. For every kind in `run.json`, spawn one background sub agent
   (`general-purpose`, inherit the model) with `brief.md` from this folder, filled
   in:

   | Placeholder | Fill with |
   |---|---|
   | `{{kind}}`, `{{dir}}` | the entry's `kind` and `dir` |
   | `{{kinds}}` | its `kinds`, comma separated |
   | `{{sheets}}` | the `sheet` path of each entry in `sheets`, one per line |
   | `{{calibration}}` | the output of `node tools/sheepdog/sheepdog.mjs brief --run <run dir> --kind <kind>`, taken per agent |

   While they run, do not commit, touch `tags.json` or rebuild.

4. When all agents are done, chase any that wrote no `result.json`, then:

       node tools/sheepdog/sheepdog.mjs record --run kits/.cache/sheepdog/<run>

   It applies the tag edits, turns new lint findings and unlisted changes into
   doubt, and stores everything in the log. The run dir is gone with the
   container; the log holds what a revert needs.

5. Rebuild, look and lint (`catalog-assets` §4). Commit the workfiles,
   `tags.json`, the log and `catalog/build`; push; open the PR.

6. Review, per the `review` skill:

       node tools/sheepdog/sheepdog.mjs review --out <scratchpad>/review-list.json

   That is the list; calibrate, build and publish it as the skill says. Tag edits
   without doubt stay off the page.

7. Report to the PO: the kinds, changes made and doubted per kind, the agents'
   `notes` from the log, and the review link.

## 2. Verdict run

Read and save the verdicts as the `review` skill's §4 says. Then, on the same
branch:

    node tools/review/review.mjs apply <verdicts> --review "Sheepdog <run>"
    node tools/sheepdog/sheepdog.mjs verdicts --file <verdicts> --run <run>

The second marks the run's changes `ok` or `nok` in the log and puts sent-back
models back as they were before the run. Do the work `apply` prints, rebuild and
lint, commit and push.

The next run's briefs take the verdicts in by themselves. `stats` gives the
counts.

The check question in `brief.md` also stands in `tools/stylecheck/prompt.md`:
change both together.
