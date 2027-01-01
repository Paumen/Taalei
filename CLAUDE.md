## Canon
* canon.md holds the rules and key decisions, and binds over every other file. Read it first. Everything else, this file included, is context.
* archive/ holds the former plan for a Dutch language game for children (spec, brainstorm, word list). It is not guidance: do not use it unless I ask.
* lint/golden.mjs is the canon test file.
* docs/kinds.md is the one source for the kind tree: how it works, how it may change, and how a model gets its kind (tools in tools/kinds).
* Canon changes go through the canon-proposal skill: drafted, checked by a reviewer following .claude/agents/canon-reviewer.md, decided by the PO on the proposal page https://claude.ai/artifact/Pp5sUgHL37z8nasTMWMEDU (source .claude/canon/proposals.html, decisions in its db collection `proposals`). Read pending decisions there at the start of a session that touches canon.
* The reset skill (/reset) restarts a task that keeps missing from the PO's words and canon.
* Hooks in .claude/hooks: guard.sh (approval prompt on edits to canon.md and lint/golden.mjs; blocks edits to .claude/settings*.json and .claude/hooks/), comment-gate.mjs (blocks new code comments), no-git-history.sh (approval prompt on git log, blame, reflog, whatchanged), golden-on-stop.sh (golden lint after model or tag changes).
* NEVER blindly reuse existing tools or helpers or copy their code for new tasks, even if the task is similar to a previous task. They might have never been successful, broken, bugged, stale, or created for totally different task or models than your new task. If you do reuse you must be sure it's suitable for the task, you must say so explicitly towards PO in session, and you must provided the specific reason you've decided reuse is possible and highly preferred. 

## Working with me
* I often type on my phone: short, with typos.
* `merge`, `Merge`, `erge`, `.erge`, `merg`, and similar all mean: merge the PR(s).
* Reply in plain English and keep it short. No jargon.
* Simpler beats more. Aim to remove lines.
* Show visual work as a render or screenshot or artefact.
* When I say merge, a passed golden lint check is enough; don't wait for deploy or any other check.
* The deploy on every push (all branches) is deliberate. Leave it as is.
* Sub agents only run proven methods and flows. They get a task and do it, then they're done. The brief holds what they need: they don't reread canon, skills or docs, and don't run repeated fix-render-lint loops. No fresh checker on their work unless I or a skill ask for it. Sheepdog's agents are the exception: they follow its brief as written.

## key files
* docs/style_brief.md is the one source for how a model should look (S1–S6). Other files point to it and don't restate it.
* Asset and material rules live in docs/asset_style_guide.md and lint/*.
* lint/golden.mjs holds the golden rules, the most critical repo rules, checked on every PR by .github/workflows/golden.yml: `node lint/golden.mjs`. A broken rule fails the PR check. The rules (R01–R12) are listed in §1 of docs/asset_style_guide.md.
* lint/glb-lint.mjs checks glb files for glTF validity, geometry, z-fighting, shading and house rules: `node lint/glb-lint.mjs kits/workfiles [--only-problems] [--json out.json]`. Needs `npm install` first (gltf-validator, pinned in package.json).
* docs/names.md is the one source for how a model is named. Rename only with `node tools/names/rename.mjs`; words people search with that are not in a name go in catalog/data/search-words.json.
* `node lint/kind-rules.mjs <kind | kit/model> [tags]` prints every rule the lint JSON holds for one kind, resolved as the lints read them (size, tri budget, materials, bands, palettes, measures), with the kind's peers. Run it before making or changing a model.
* Other lints check catalogue models against the rules in lint/*.json and the style guide. They read catalog/build/catalog.json, so run `node catalog/tools/build-catalog.mjs` first after model changes: `node lint/measures.mjs [ids]` (measures, lint/measures.json), `node lint/size.mjs` (size per kind, kit sizes), `node lint/tpu.mjs` (tri budget), `node lint/mat.mjs` (kind → materials), `node lint/palette.mjs` (material colours), `node lint/colours.mjs [ids]` (every colour over 9% of a model's surface belongs to one of its materials, read from the glbs; checked on every PR), `node lint/bands.mjs` (kind colours), `node lint/backface.mjs` (back faces, from catalog/build/backfaces.json made by `node catalog/tools/backfaces.mjs`), `node lint/sides.mjs [ids]` (round loops over 32 sides, read from the glbs), `node lint/ceramic.mjs [ids]` (ceramic pots shaded by facing within their band range, read from the glbs; set with `node tools/import/ceramic-shade.mjs`), `node lint/glass.mjs` (see-through glass: part name and one shared material, read from the glbs; set with `node tools/import/see-through.mjs`), `node lint/glow.mjs` (tag `special-emissive` and the `glow` material go together, and the glow is not one flat tone, read from the glbs; set with `node tools/import/glow.mjs`), `node lint/flat.mjs [ids]` (no gradient in any colour, read from the glbs; set one with `node tools/import/v-profile.mjs`), `node lint/twine.mjs [ids]` (rope models are in the twine band and its stripes show, read from the glbs; set with `node tools/import/twine-uv.mjs`), `node lint/surface.mjs [ids]` (seat, mattress and table top heights per kind, read from the glbs), `node lint/tags.mjs` (special reasons, grid tag against size, one kind per material or recolour group), `node lint/names.mjs [ids]` (model names against docs/names.md: zeros, lone endings, words to avoid, joined words and typos; words to avoid are `names.avoid` in lint/variables.json; checked on every PR), `node lint/hardware.mjs [ids]` (fitted knobs, handles, dials, levers, bars, rings and buttons still have the shape of their piece, read from the glbs; checked on every PR).
* tools/renders/render.mjs can be used to render glbs in various ways. If you make copies of glbs and want to render them, make sure you add the shared color map such they can find it. Most render modes will show backfaces in mangenta, if those are pre-existing and irrelevant for the task at hand, ignore them.
* A workfile in kits/workfiles is the asset itself.
* Animation and skinned shape data that two or more animated workfiles share is stored once in kits/anims (one .bin per group of models that move the same nodes, joined when they hold the same data, named after what it holds in tools/anims/names.json); those workfiles point to it. `node tools/anims/share.mjs` rebuilds kits/anims. Smoke columns (Smoke_* nodes) all use one chimney or one funnel rig, set by `node tools/anims/smoke.mjs`; run it, then share.mjs, after adding or changing smoke. readGlb/parseGlb (with a path) pull that data in, writeGlb points a workfile back at it, and copyGlb copies a model outside kits/workfiles whole.
* catalog/ contains pages that show current catalog glb models as thumbs and 3d, a TBD overview of glbs outside the catalog, an NPC overview of characters and animals split off from TBD (list in catalog/data/npc.json), a Reject overview of models turned down for style or as a duplicate (list with a reason per model in catalog/data/rejects.json), a Judge page (catalog/app/judge.html) to judge models one at a time (OK, Fix with reasons, Later) with tabs for all, lint and flagged models and a copy button for the verdicts; it also takes `?tab=lint|flagged`, `?source=tbd|reject|npc`, `?kit=`, `?ids=` and `?list=<name in catalog/data/lists>`, a kind limits swipe page (catalog/app/limits.html) that shows each kind with at least three models from two kits in a to-scale line-up, without scale-tagged models, to pick its measure (longest or height) and min/max or skip, kept in the browser and exported as JSON, a model scale comparison page, a kit size curves page (catalog/app/size-curves.html, built by catalog/tools/size-curves.mjs), and an Info page (catalog/app/overview.html) with a kits table, models per artist and top-level kind, and the kinds tree, read from catalog/build/catalog.json, packs.json, size-curves.json and lint/*.json.
* Flags, comments, tag edits and colour marks made on the Catalog and Judge pages are kept in the browser and, once a GitHub key is connected there, in issue #1475. `node tools/feedback/feedback.mjs list` reads the open ones, `done` closes them; the page hides tag edits and colour marks the catalogue already meets. Handling them is the catalog-extract skill.
* Importing a pack: the import skill (.claude/skills/import), from adding the source zip to workfiles, scale, building grid and source colours.
* kits/sources contains original cc0 files in zip, kits/workfiles contains selected, normalize and modified glb for catalog.
* kits/sources, kits/reject, kits/tbd, kits/npc and scenes are symlinks into the public repo Paumen/lp-sources, cloned next to this repo (../lp-sources). Clone it only when a task needs source zips, reject, TBD or NPC models, or scenes (build-lists.mjs, import tools, adding a pack, scene work); commit changes there in that repo.
* tools/review/review.mjs runs the review skill (.claude/skills/review): doubtful model changes go to the PO as a before/after artifact page with verdicts (Keep, Try again, Undo; more: Relax rule, Other) and a comment; risk and what a card shows are set by the tool, the same for every flow; `apply` reverts and lists the work left. With only one or two doubtful models, ask in chat with a before/after render instead.
* Level of detail: the triage skill (.claude/skills/triage) goes first and picks the fix per part; detail (.claude/skills/detail) cuts triangles with tools/detail/slim.mjs; lod (.claude/skills/lod) fixes thin and too-coarse models with tools/thin, its fixer is one regular Claude Code sub agent per batch, and .claude/agents/fresh-checker.md checks its results.
* Flagged looks: the diagnose skill (.claude/skills/diagnose) finds the cause behind a vague flag (glitch, shading, colour, chunky, coarse) and picks a fix direction before any hand fix.
* tools/sheepdog/sheepdog.mjs runs the sheepdog skill (.claude/skills/sheepdog): random kinds fixed per kind by sub agents, logged in tools/sheepdog/log.json; every run ends with a review (.claude/skills/review) of its changes, whose verdicts revert and calibrate.
* scenes/ holds scenes made of workfiles. scenes/<name>/layout.json (floor rows, wall patterns, zones of placed models) builds into scenes/<name>/<name>.glb with `node tools/scenes/build.mjs scenes/<name>/layout.json`, which also lists items that overlap or leave the room. scenes/view.html?s=<name> shows it. The glb holds copies of the workfiles, so rebuild a scene after changing a workfile it uses. A model tagged `mounted` hangs or is fixed above the floor: give it a `y` in the layout.
* The knob, handle, bar, lever and ring pieces (wood, steel, gold, iron) are catalogue models in kits/workfiles/taalei-kit (kind specials-shared), designed in the configurator artifact https://claude.ai/artifact/Ec6uQ6MB1mPynwVh3XNYjd and exported from it as glb; the train headlight (`train-headlight`) comes from ken-train/locomotive-1. A fitted model names its pieces and their spots in its own file (asset extras `hardware`). Switch a piece with `node tools/hardware/fit.mjs --swap=wood-knob=gold-knob <kit/model | all>`; after changing a piece glb, run `node tools/hardware/fit.mjs all` to refit every model. `node tools/hardware/find.mjs kit/model` finds and fits the hardware on a new model; per-model corrections (none, piece swaps, keep) live in tools/hardware/overrides.json.
* kits/parts holds the character parts library, outside the catalogue: every character in kay-adventurers and taalei-kit split into parts per slot (face, eyes, torso, arms, legs, …), deduplicated, with recolours linked and a plain base set. kits/parts/parts.json lists parts, users, catalogue wearables and the plain preset. Part names (look words, never character names) and merges of look-alike parts are set in tools/chars/names.json. Rebuild with `node tools/chars/parts.mjs`; it checks every character is fully covered by its parts. Face paints (slot `paint`) come from tools/chars/paints/*.svg: tools/chars/paint.mjs, run by parts.mjs, clips each onto the skin of every face shape (one glb per shape, listed under `fits`). catalog/app/characters.html puts a character together from parts (configurator, recipe as JSON); catalog/app/parts.html shows every part per slot.

## what's akready installed at setup
installed:
Python (pip)
* mcp ≥1.0, cairosvg, matplotlib, graphviz

npm (global)
* eslint 9, globals 15, prettier 3
* stylelint 16 + configs: standard 36, recess-order 5, declaration-strict-value 1
* alpinejs 3, three 0.185, playwright 1

apt
* imagemagick, graphviz

Browsers
* Playwright Chromium (+ system deps)

Binaries
* GitHub CLI (gh), latest release → /usr/local/bin

Conditional (only if claude CLI present)
* registers claude-design MCP server (user scope, HTTP)
