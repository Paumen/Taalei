## Canon
* canon.md holds the rules and key decisions, and binds over every other file. Read it first. Everything else, this file included, is context.
* archive/ holds the former plan for a Dutch language game for children (spec, brainstorm, word list). It is not guidance: do not use it unless I ask.
* Canon changes go through the canon-proposal skill. Read the pending decisions on its proposal page at the start of a session that touches canon.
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

## Where things are
* `kits/workfiles/<kit>/<name>.glb`: the catalogue models. A workfile is the asset itself.
* `docs/style_brief.md`: how a model should look (S1–S6). `docs/asset_style_guide.md`: tags, measures, materials and colours. `docs/kinds.md`: the kind tree and how a model gets its kind. `docs/names.md`: how a model is named; rename only with `node tools/names/rename.mjs`. Each is the one source for its subject: other files point to it and don't restate it.
* `docs/tools.md`: the lints, model editing tools by kind, material, colour and rule, catalogue pages, fitted hardware (knobs, handles), animations and smoke, character parts, and scenes. Read its section before working on one of these.
* `node lint/golden.mjs`: the golden rules, checked on every PR. `node lint/kind-rules.mjs <kind | kit/model> [tags]`: every rule for one kind; run it before making or changing a model.
* `node tools/renders/render.mjs`: renders glbs. Copies need the shared color map next to them (`Textures/colormap.png`). Most modes show back faces in magenta; ignore ones that were there before and don't matter for the task.
* `node catalog/tools/build-catalog.mjs`: rebuilds the catalogue after model or tag changes.
* `kits/sources`, `kits/reject`, `kits/tbd`, `kits/npc` and `scenes` are symlinks into the public repo Paumen/lp-sources, cloned next to this repo (../lp-sources). Clone it only when a task needs source zips, reject, TBD or NPC models, or scenes (build-lists.mjs, import tools, adding a pack, scene work); commit changes there in that repo.

## Already installed
* Python: mcp, cairosvg, matplotlib, graphviz. apt: imagemagick, graphviz.
* npm, global: eslint 9, globals, prettier 3, stylelint 16 with configs, alpinejs 3, three 0.185, playwright 1 with Chromium.
* GitHub CLI (gh).
