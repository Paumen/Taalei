# Asset style guide

Scope: items in the catalogue. How a model should look is in `docs/style_brief.md` (`S1`–`S6`); this guide holds tags, measures, materials and bands.

## 0. Reading the rules

For a model of a given kind, every rule on its ancestor kinds also applies.

**Tag fields**

| id | field | job | set |
|---|---|---|---|
| `F01` | `material` | what it is **made of** | closed, parented |
| `F02` | `kind` | what it **is** — form cohort | closed, hierarchical, **exactly one** |
| `F03` | `size` | rough bbox: `xs` `s` `m` `l` `xl` | closed, measured |
| `F04` | `tag` | kit/artist, theme, flags (`hero`, `plural`, `animation`, `comp`, `pickup`, `broken`, `piece`, `mounted`, etc.) | open |
| `F11` | `attribute` | a property read off the model in steps (`storeys`, `style`, `grid`, `scale`) | closed, **at most one per attribute** |

**[F05] Term.** A term is one of:

| term | matches |
|---|---|
| `*` | every model, or every group |
| `kind:<id>` | that kind and its descendants |
| `mat:<id>` | models carrying that material tag or a subtype of it |
| `mat=<id>` | that material tag exactly |
| `tag:<id>` | models carrying that open tag |
| `size:<xs\|s\|m\|l\|xl>` | models measured at that size |
| `model:<kit/name>` | that one model |
| `<field><op><number>` | a recorded numeric field compared: `nmat>=5`, `tris<100`; ops `= > >= < <=` |
| `D<nn>` | the models the definition's term matches |
| `!<term>` | models the term does not match |
| `<term> & <term>` | models both terms match |
| `<term> \| <term>` | models either term matches; `&` binds before `\|` |

In a value, a material id ending in `:` (`wood:`) means that material or any subtype. `any` means every band.

**[F06] Subject.** What the assert is about: `model`, a field recorded per model in `catalog/build/catalog.json`, `nmat`, `dim:w`, `dim:d`, `dim:high`, `dim:longest`, `band`, `mat:<id>` or `part:<name>`.

**[F07] Assert.** `min` (subject ≥ value), `max` (≤), `range` (a–b), `is` (every value the subject carries is among the tokens), `not` (never the token), `has` (at least one of the tokens; others allowed). A `min` or `max` value may name a numeric field with a factor (`nmat × 2`).

**[F08] Combining rows.** A row whose `except` matches the model does not apply. Rows that apply and do not disagree all hold. When two rows assert on the same subject and disagree, the more specific row wins:

1. a `part:` subject over a `mat:` subject, and a `mat:` subject over `model`;
2. a §5.2 or §5.3 row over a §5.1 row;
3. a row naming a deeper kind over a row naming a shallower kind;
4. any term over `*`.

**[F10] Rules that live in the JSON.** Measures (§2.2) read `lint/measures.json`. Five tree checks read `lint/kinds.json` and `lint/materials.json`: size and tri budget (§2.3), kind → materials (§4.1), material palettes (§5.1) and kind bands (§5.2). A field set on a kind or a material holds for everything under it; the deepest one is read. Each check reads only its own rows, so §5.1 and §5.2 never widen or fault each other. Exemptions live in `lint/variables.json`. Each lint's `--help` gives its fields and how it reads them. `node lint/kind-rules.mjs <kind | kit/model> [tags]` prints all of them for one kind, resolved: read it before making or changing a model.

**Definitions**

| id | term | definition |
|---|---|---|
| `D01` | high | the bounding-box Y extent |
| `D02` | tri budget | `tpu`: tris per unit of footprint × height, each floored so a small model is not read as dense |
| `D04` | variant group | models that read as one thing; `main` is the one shown |
| `D05` | longest | an object's largest extent |
| `D06` | grid part | a kind with `grid` in `lint/kinds.json` (per `F10`) |

**Colour bands.** `column,row` cell of the 16 × 4 grid of `kits/colormap.png`; names and cells are under `bands` at the top of `lint/materials.json`. Each band is a vertical gradient: UV 0 is its lightest end, 1 its darkest. On `amber`, paint and gold sit in the lightest two thirds; the darkest third is burnt orange, for glow. Three exceptions, each set by a tool in `tools/import`:

- `twine` is a tile of 45° two-tone stripes for rope, u around the strand and v along it.
- `glass` carries one soft diagonal streak per piece (`glass-uv.mjs`).
- Cut log and stump ends carry growth rings around a darker pith (`end-grain.mjs`, `--up` for a stump top).

---

## 1. Global

**Golden rules** — the hardest rules, checked on every PR by `node lint/golden.mjs` straight from the workfiles. A broken rule fails the PR check. Values in `golden` in `lint/variables.json`.

- **`R01`** — No catalogue model's longest side is under 0.05. A smaller model is scaled up to 0.05 or rejected for `size`. A thing under 1.6 cm in real life, smaller than a die (`taalei-kit/dice`), is rejected. `kind:specials-shared` is exempt.
- **`R02`** — Every vertex normal is unit length, as the glTF validator reads it.
- **`R03`** — No triangle with corners in different colormap cells.
- **`R04`** — No scale on a root node: the size belongs in the geometry.
- **`R05`** — Every model has triangles.
- **`R06`** — The only texture is `Textures/colormap.png`.
- **`R07`** — No transparency: every material is opaque. `glass-transparent` and models with an animation clip (`animation`) are exempt.
- **`R08`** — No PBR factors: every material is metallic 0, roughness 1. `glass-transparent` is exempt.
- **`R09`** — One draw call per model. `glass-transparent`, `glow` (a model with a material named `glow`), `animation` and `tba` are exempt.
- **`R10`** — Every workfile has exactly one kind, a node of `lint/kinds.json`, and every tagged model has a workfile.
- **`R11`** — Every material tag is a node of `lint/materials.json`, and no model carries a material together with a subtype of it.
- **`R12`** — Every kind in `lint/kinds.json` has a workfile tagged with it or a subkind.

- **`S1`–`S6`** — Form, features, repetition, proportion, finish and colour: `docs/style_brief.md`. `node lint/flat.mjs [ids]` warns when no colour on a model has a gradient (`S6`).
- **`I05`** — Like its deepest kind in shape, colour and style; what sets its type apart stays (`S2`).
- **`I06`** — No outline, unless the outline is a core feature (`P04`).

---

## 2. Geometry

Everything measured off the mesh: extents, counts, pivots, band counts.

`tag:plural` and `kind:specials-set` are exempt, except from `G27` and `G28`.

### 2.1 Construction & placement

| id | when | except | subject | assert | value |
|---|---|---|---|---|---|
| `G01` | `*` | `tag:hero` | model | range | typically 8–16 sides per full circle, up to 32 for specific kinds, where the model has a round cross-section; shaded smooth (`S5`) |
| `G28` | `*` | — | `backface` | max | above: 0.2% warning, 0.5% error; below: 0.5% warning, 5% error |

`node lint/sides.mjs [ids]` warns on a round loop over `sides.max` sides (`lint/variables.json`); `tag:hero` is left out, as in `G01`.

`G28` is the largest share of a model's silhouette that shows back faces, above the horizon and from straight below. A changed model may not grow any view's share by more than `backface.worse`. Limits in `backface` in `lint/variables.json`; `node lint/backface.mjs --help` says how it measures.

`G04` (tri budget) is `tpu.max` in `lint/kinds.json` (§2.3); a `tag:hero` model gets twice the budget (`tpu.tagFactors` in `lint/variables.json`). A model's total tris stay under `tris.max` (`lint/variables.json`), for every tag and every kind except `kind:specials-set-building`; `tag:hero` doubles it. `G05` and `G06` (grounded, centred) are in `lint/measures.json`.

### 2.2 Measures — in `lint/measures.json`

One row per rule that asserts on one recorded field of one model, with `F05` terms in `when` and `except`.

- **`G27`** — 0.005 is a hard floor: no part gets thinner and no fix aims below it. `thinneed` is `thin.min` on the kind in `lint/kinds.json` (per `F10`, 0.026 by default). `minTube` under `thinneed` is an error, except on `sq-pool/changing-stall` (its fitted steel handle), `mint/garden-swing-wood` and `taalei-kit/paper-lantern` (their ropes and cords). `minWall` under 0.005 is an error, except on `taalei-kit/newtons-cradle` (its strings), and under 0.006 a warning on kinds whose `thin.min` is over 0.005, vases left out.
- **`G34`** — `minWall` is capped on thin-walled drinkware: 0.010 on glasses and cups, 0.013 on stemware, 0.016 on goblets, a warning. A model holding a liquid is exempt, since the drink reads as wall. It cannot see a thin stem under a thick wall.
- **`G13`** — Bands are capped at `bands.max` on the kind in `lint/kinds.json` (per `F10`, 5 by default). A kind raises it only where several colours define the thing itself.
- **`G36`** — Only kinds with `seethrough` in `lint/kinds.json` may carry `glass-transparent` (§4.3). Every other kind keeps its glass opaque.
- **`I01`** — `thickRel`, the model's thickness against the median of its kind, warns below 0.5, on leaf kinds with at least 8 models only. It points at parts that may be too thin (`S4b`).

Run `node lint/measures.mjs [row ids]`; `--help` says how the fields are measured.

### 2.3 Size and budget

`kind:specials-set`, `kind:building-whole-work-commercial-skyscraper` and `kind:infra-route-platform-deck` are exempt. `tag:comp`, `tag:plural`, `tag:broken`, `tag:pickup` and `tag:piece` are exempt from the extents, and only `tag:plural` from the budget (`lint/variables.json`). Of these, only `kind:specials-set-building` is exempt from `tris.max`.

Limits sit on the kind in `lint/kinds.json`: `high` or `longest` min and max, and `tpu.max` (`D02`). A `scale-small` or `scale-big` model is held to its kind's `scale`. A kit far off the middle of its kinds' ranges is reported as a kit size. `node lint/size.mjs --help` and `node lint/tpu.mjs --help` say how each is read.

**Setting limits.** Every kind with models sets a min and a max of its measure, on steps: 0.05 below 0.5, 0.1 from 0.5 to 1, 0.2 from 1 to 2, 0.5 from 2 up.

- One thing of a standard real-life size: the narrowest range that holds three quarters of its models; a single step when that range is wider than ×1.6.
- Any other object kind with ten or more models: the narrowest range, at least ×1.5 wide, that holds nine in ten of them.
- Mixed kinds and the rest: the range that holds all their models, at least ×1.5 wide.
- A `scale` value whose models do not fit the multiplied limits is set as limits of its own.

**`G33`** — Furniture a character uses is sized to the character, not to real life. The surface the character touches sits at this height, within 0.03. It is `surface` on the kind in `lint/kinds.json` (per `F10`), checked by `node lint/surface.mjs [ids]` and set with `tools/import/leg-stretch.mjs`:

| surface | height |
|---|---|
| seat: chair, stool, bench, desk chair, sofa, lounge chair, toilet | 0.20 |
| mattress top | 0.22 |
| coffee table top, bathtub rim | 0.25 |
| side table top, top of a railing | 0.30 |
| bar stool seat; dining table, desk, counter, sink or stove top | 0.35 |

A table top sits 0.15 above the seat that goes with it. Floor beds, bedrolls, loose bed covers, stair handrails, race-track rails and kerbs keep their own height; so do folded chairs, sloping market tables and urinals (`surface.exemptModels` in `lint/variables.json`). Railings are checked by eye.

**`G35`** — The character is the base every other size is read against. Measured on the Taalei and KayKit characters, standing, without headgear:

| measure | value |
|---|---|
| height | 0.70 (0.65–0.70) |
| head: high × wide × deep | 0.33 × 0.33 × 0.31 |
| head against height | just under half: the character is about 2 heads tall |
| chin | 0.35 |
| shoulder | 0.335 |
| torso wide × deep | 0.24–0.31 × 0.21–0.25 |
| hip joint | 0.16 |
| knee | 0.09 |
| leg: wide × deep | 0.065 × 0.065 |
| foot long | 0.125 |
| arm long, shoulder to fist end | 0.23 |
| arm span | 0.59 |
| forearm thick | 0.065–0.08 |
| fist: long × high × deep | 0.07 × 0.08 × 0.08 |
| fist centre, arms hanging | 0.13 |
| sit height, seat to top of head | 0.58 |
| top of head, seated on a 0.20 seat | 0.78 |

A grip the fist closes around is 0.03–0.05 thick, as on the KayKit weapons.

Rule of thumb for a model's size against real life:

| real-life thing | factor |
|---|---|
| tiny, up to about 3 cm: die, coin | × 3 |
| headgear and things worn on the head | × 1.5 |
| character, furniture, doors, long tools | × 0.5 |
| large, 4–6 m: car, small boat, cargo container | × 0.3 |
| huge, from about 8 m: tree, plane, ship, street light | × 0.2 |

Rule of thumb for an animal's size, so animals line up with each other and with the rest. Mammals on land: Take the real back height and the real length from nose to rump, without tail, antlers or raised neck. Real size is √(back height × length) in metres; model size, measured the same way, is 0.53 × real size^0.6. A sea mammal goes by its full length: 0.575 × length^0.6. A sitting animal takes the factor of its standing kind. Within about 5% is good.

| animal | model back height |
|---|---|
| elephant, giraffe (top of head 1.8) | 0.9–1.1 |
| camel, hump included | 0.85 |
| horse, rhino | 0.65 |
| cow, bull, hippo | 0.6 |
| zebra, donkey, stag, reindeer, llama, polar bear | 0.55 |
| deer, alpaca, lion, tiger, bear, gorilla | 0.5 |
| sheep, pig, wolf, panda | 0.4 |
| shepherd dog, husky | 0.35 |
| fox, small dog, cat | 0.15–0.3 |

| sea mammal | model length |
|---|---|
| whale | 2.8–3.45 |
| orca | 2.0 |
| dolphin, orca calf | 1.0–1.1 |
| seal | 0.75–0.85 |

Any other animal goes by its longest real side in the pose it has, fins and tail included: model longest side is 0.575 × metres^0.6. A giant monster version takes `scale-big`.

| animal | model longest side |
|---|---|
| great white shark | 1.3–1.55 |
| crocodile, hammerhead | 1.0–1.25 |
| tuna | 0.8 |
| sea turtle, swan, king penguin, eel | 0.55–0.7 |
| bald eagle, salmon | 0.5 |
| macaw, duck, lobster | 0.35–0.4 |
| chicken, mackerel, crab, blue tang | 0.25–0.3 |
| pigeon, starfish | 0.2–0.25 |
| songbird, clownfish | 0.15–0.2 |
| frog, dragonfly | 0.1–0.13 |

**`P10`** — Building parts share one size system. They are building-part walls, floors, roofs, doors, windows, pillars, frames, corridors and gates, and stairs, platforms and ramps.

- A storey is 1.0 high and a wall tile 0.5, 1, 2 or 3 wide.
- Parts sit on the grid steps (`T13`).
- A door opening is at least 0.4 wide and 0.8 high; a loose door fits it.
- A floor tile has a slab 0.05 thick; what stands on it keeps its own height, and a pit or block below or above the slab keeps the tile as it is.

### 2.4 Boxes and part counts

`tag:comp`, `tag:plural` and `kind:specials-set` are exempt.

| id | when | except | subject | assert | value |
|---|---|---|---|---|---|
| `G18` | `kind:container-bulkcontainer-barrel` | — | `part:side plank` | range | 8–14 |
| `G20` | `kind:container-bulkcontainer-barrel \| kind:container-carried-bucket` | — | `part:hoop` | max | 3 |

---

## 3. Taxonomy

What a model *is*, before any material or colour question.

The kind tree, how it may change and how a model gets its kind: `docs/kinds.md` (`T01`, `T02`, `T08`–`T11`, the building tests).

| id | when | except | subject | assert | value |
|---|---|---|---|---|---|
| `T03` | `*` | — | `tags` | is | the artist tag from the kit, for every artist who is known |
| `T04` | `tag:plural` | — | model | is | several instances of one thing in one model |
| `T05` | `mat:special` | — | `reasons` of the tag in `catalog/data/tags.json` | has | the model, with its bands and why |
| `T07` | `kind:building-whole` | — | `storeys` | is | the storeys read from the model, in steps of 0.5; mandatory, and the only size a building is held to |
| `T12` | a kind with `scale` in `lint/kinds.json` | — | `scale` | is | `scale-small` for a clearly smaller version (half, low, short, small), `scale-big` for a clearly bigger one (double, high, long, tall); none for the regular size. A new split on size may be an attribute as well as a kind |
| `T13` | `D06` in a kit of `lint/grid.json` | — | `grid` | is | its size on the building grid in steps of 0.5, as `grid-2x1` |
| `T14` | `kind:building-whole` | — | `style` | is | one of `style-early-medieval`, `style-high-medieval`, `style-medieval`, `style-castle`, `style-classic`, `style-farmstead`, `style-modern`, `style-scifi`, `style-desert`, `style-other` |

- **`T06`** — A `tag:pickup` model is deliberately scaled differently when found and when collected, and is exempt from size rules.
- **`T07`** — Storeys read from door height, wall bands and floor lines; a room in the roof is half a step. Where they do not read, take the height against the kit's own storeyed buildings. Not on `comp`, `plural`, `pickup`, `broken` and `piece`.
- **`T13`** — Width × height for a wall, frame, gateway or doorway; width × depth, longest side first, for a floor, roof or corridor; only the height for a pillar (`grid-h1`); width × depth × height for stairs, platforms and ramps (`grid-1x1x1`). Half steps read `grid-0-5x1`. A model within 20% of the steps sits on them; only trims, eaves and log ends stick out past its cell, by at most 15%. None on corners, end caps and eaves. The floor, wall and roof units carry no `scale`. `node lint/tags.mjs` checks the size against the tag, and `T05`, `D08` and `D09`.

---

## 4. Kind → materials

What a kind is made of. Colour follows from §5.

`kind:specials-set` is exempt.

### 4.1 In `lint/kinds.json`

On the node of the kind: `mat.«material»` asks a model that already carries the material to carry the right subtype, `has` asks for a material outright. `node lint/mat.mjs --help` gives the format.

`lint/materials.json` says which tags count as under `«material»`, by its tree. The top nodes `mineral`, `plant`, `animal` and `polymer` only group and are never carried. `special` is held out of the check; `special-liquid`, `special-emissive`, `special-food` and `special-organic` are plain materials, not under `special`.

### 4.2 The rest

Parts, things and groups the catalogue does not record. Checked by eye.

| id | when | subject | assert | value |
|---|---|---|---|---|
| `M10` | `kind:container-carried-bag` | `part:fastener, closure` | is | `textile-rope`, `leather` |
| `M12` | `kind:container-kitchenware-drinkware` mug, cup, tankard | `part:hoop, handle` | is | `metal-iron-mid`, `metal-iron-dark`, `metal-steel` |
| `M13` | `kind:container-kitchenware-drinkware` cup | model | has | `wood:`, `ceramic` |
| `M15` | `kind:handheldtool-weapon \| kind:handheldtool-craft \| kind:handheldtool-field` | `part:handle` | is | `wood:`, `textile-cloth:` |
| `M16` | `kind:handheldtool-weapon` | `part:strap` | is | `textile-cloth:`, `leather` |
| `M17` | `kind:handheldtool-weapon \| kind:handheldtool-craft \| kind:handheldtool-field \| kind:actor-worn-armor-shield`, except `M18` fasteners | `part:grip, fastener, join` | is | `textile-cloth:`, `textile-rope`, `leather` |
| `M18` | `*` fastener joining `stone`, `bone`, `metal-steel` to `wood` | `part:fastener` | is | `leather` |
| `M21` | `kind:actor-worn-apparel` belt, shoe, strap | model | has | `leather` |
| `M24` | `kind:infra-vehicle-water` | `part:sail` | is | `textile-cloth:` |
| `M25` | `kind:infra-vehicle-water` | `mat:wood` | min | 2 |
| `M28` | `kind:writing-document-book` | `part:strap, band, binder, corner` | is | `leather`, `metal-iron-mid`, `metal-iron-dark`, `metal-steel` |
| `M32` | `*` sticks, unworked poles | model | is | `bark` |
| `M35` | `kind:building-part-roof` carrying `sienna` or `terracotta` | model | has | `ceramic:` |
| `M38` | `kind:building-part-wall \| kind:building-part-floor \| kind:resource-material-stone-brick` bricks | `mat:stone` | is | `stone-masonry-light`, `stone-masonry-mid`, `stone-masonry-dark` |

### 4.3 See-through glass

Glass you can see through is tagged `glass-transparent`, whatever the model; opaque glass uses the `glass` band.

- Kinds: `G36`. A kind gets `seethrough` when what is inside its glass is worth seeing.
- The glass is its own part named `glass`, a child of the part it sits on, so it moves along in an animation.
- One material, `glass` in `lint/variables.json`, the same for every model. After changing it: `node tools/import/see-through.mjs --all`.
- Only single or double sided differs. Double where the back of a pane can be seen past everything else, from any side the model shows, its open doors and lids included. Single everywhere else, closed panes and bottles too.
- What was hidden behind opaque glass now shows: liquid is a body of its own with a flat top, and nothing inside is cut open.

`node tools/import/see-through.mjs <glb>` turns the `glass` band of a model see-through; `node lint/glass.mjs` checks all but the last two points.

### 4.4 Glow

The parts of a `special-emissive` model that give light have a material of their own, named `glow` in `lint/variables.json`: they keep their `amber` in the dark. Amber that is paint, not light, stays on the shared material.

`node tools/import/glow.mjs <glb>` sets it on every amber part; `--list` shows the parts, `--parts` picks them; `--from=<band>` takes parts of another band and makes them `amber`. `node lint/glow.mjs` checks that tag and glow go together, not which parts glow.

---

## 5. Subject → colour

Every row names the set of bands its subject may draw from. How rows combine: `F08`.

`kind:specials-set` is exempt.

### 5.1 Material palettes

One row per material: the bands a model carrying it may draw from, as `bands` on the material's node in `lint/materials.json`; a size or a kind can change the list (`node lint/palette.mjs --help`). Every colour on 6% or more of a model's surface has to be in the list of one of its materials (`node lint/colours.mjs --help`).

Glass carries a subtype (`glass-clear`, `glass-transparent`, `glass-tinted`, `glass-screen`, `glass-mirror`), except opaque vessels, which carry `glass`. Lit lantern and lamp panes are `special-emissive`.

### 5.2 In `lint/kinds.json`

The bands a kind may draw from, on its node as `band` or `band.«material»` (`node lint/bands.mjs --help`).

### 5.3 The rest

Checked by eye. Each row names a thing the catalogue does not record, a `part:` the mesh does not label, `any`, or a condition beyond a band list.

| id | when | subject | assert | value |
|---|---|---|---|---|
| `B39` | `*` chocolate | model | is | `chestnut`, `bark` |
| `B40` | `kind:handheldtool-weapon \| kind:handheldtool-craft \| kind:handheldtool-field` | `part:wrapped grip, binding` | is | the band of its material (`M17`): `twine` for rope, `bark` for leather, `taupe` within UV 0.02–0.40 for cloth |
| `B42` | `kind:infra-vehicle-water & !sails` | `mat:textile` | is | `ivory`, `hunter`, `slate` |
| `B43` | `kind:portable-canopy` canvas | `mat:textile` | is | `ivory`, striped `sienna` and `ivory` |
| `B46` | `kind:writing-document-scroll` | `part:text` | is | `slate` |
| `B47` | `kind:writing-document-scroll` | `part:accent` | is | `sienna`, `hunter`, `azure` |
| `B51` | `kind:nature-flora & !kind:nature-flora-tree \| kind:nature-flora & kind:nature-flora-tree-palm` | `part:stem, leaf` | is | `moss` |
| `B55` | `kind:nature-fungi` | `part:cap` | is | `sienna`, `camel`, `ivory`, `taupe` |
| `B57` | `*` | `part:dried stalk` | is | `taupe` |
| `B58` | `*` | `part:flame, glow, light` | is | `amber`, with the lane's UV range not 0 (`node lint/glow.mjs`). Fire, embers and lava use the whole band: lightest at the base or heart, burnt orange at the tip or rim. Lamps, panes, screens and signs stay in UV 0–0.42, lightest at the top. A carved pumpkin has light faces and burnt orange cut edges. The glow on rock beside lava `sienna` |
| `B79` | `*` | `mat:textile-rope` | is | `twine`, with its stripes showing (`node lint/twine.mjs`) |

**Shading.** `B59`–`B78` set light and dark inside a band. `tag:plural` is left out of all of them. "Detail stays" means each face keeps its own light and dark on top of the gradient. Set with `v-profile.mjs`, `flora-shade.mjs`, `roof-tone.mjs` and `ceramic-shade.mjs` in `tools/import`; their `--help` gives the options per row.

| id | when | part | shading |
|---|---|---|---|
| `B59` | `kind:nature-flora-tree-conifer` | foliage | per tier, UV 0.08 at the top to 0.85 at its rim; undersides 0.92. A tier is foliage bounded by undersides |
| `B61` | `kind:nature-flora-tree & !kind:nature-flora-tree-conifer & !kind:nature-flora-tree-palm` | foliage | as `B59`, per canopy blob, to 0.85 at its bottom |
| `B60` `B62` | the trees of `B59` and `B61` | trunk; for `B62` also branch | UV 0.80 where the foliage starts to 0.20 at the base |
| `B63` | `kind:nature-rock` | rock | per piece, lighter at its top and darker at its bottom; detail stays |
| `B64` `B65` `B66` | `kind:building-whole`; `kind:building-part-wall \| kind:infra-barrier-wall`; `kind:infra-vehicle` | all | as `B63`, close to the piece's own lightest and darkest; undersides and covered spots stay |
| `B67` `B68` `B69` | `kind:building-part-roof`; `kind:infra-barrier-fence`; `kind:building-part-wall-door \| kind:infra-route-platform-stilt \| kind:building-part-pillar \| kind:building-part-stairs` | all | as `B64`, except a piece whose darkest point is in its upper half, which stays as it was |
| `B70` `B74` | `kind:nature-flora & !kind:nature-flora-tree & !kind:nature-fauna-coral`; `kind:nature-flora-tree-palm` | foliage, stem in `moss`, `hunter`; palm frond in `moss` | per piece, light at its top to dark at its bottom, undersides darkest; detail stays |
| `B71` | `kind:nature-fungi`, except cut halves and slices | cap | light at the cap top to dark at its rim, undersides darkest; detail stays |
| `B72` | as `B71` | stem | dark under the cap to light at the base |
| `B73` | `kind:nature-remains-deadwood` | bark | over the whole model, light at the top to dark at the base; detail stays |
| `B75` | `kind:nature-flora-tree-palm` | trunk in `tan` | as `B60`; detail stays |
| `B76` | `kind:nature-fauna-fish \| kind:nature-fauna-starfish` | all | per piece, darker at its top and lighter at its bottom; detail stays |
| `B77` | `kind:building-part-roof`, and the roof of `kind:building-whole` and `kind:portable-canopy`, except sci-fi metal roofs | roof surface: the band seen most from above | one band and one gradient by roof type, below. Overrides `B64` and `B67` on the roof |
| `B78` | `kind:container-vessel-pot` carrying `ceramic:` | the bands its ceramic tags name | shaded by facing: up lightest, sides in the middle, down darkest |

- **`B77`** — Band by roof type: ceramic `sienna`, wood `chestnut`, thatch `tan`, stone `taupe`, metal `nickel`, cloth its own. Pitched, cone and dome pieces run light at the top to dark at the eave, flat pieces take one tone, faces under the roof are darkest; values in `roof-tone.mjs --help`.
- **`B78`** — `ceramic-light` is `ivory`, `ceramic-mid` `terracotta`, `ceramic-dark` `sienna`; ranges in `ceramic.ranges` in `lint/variables.json`. Body colour by kind in `lint/kinds.json` (`band.ceramic`). `ivory` is free as a rim, band or stripe. A pot's other colours are files of their own, named after the pot with a letter or number and no colour (`jug-b`), in one `D09` group. Checked by `node lint/ceramic.mjs [ids]`.

---

## 6. Governance & process

Who assigns what:

- **`P04`** — When an asset has an outline, Claude tells the PO.
- **`P05`** — A change that drops a kind below the `T08` numbers is flagged for the PO to decide. A kind already below them, with no change in its numbers, is not flagged or folded into its parent.

Making and validating:

- **`P06`** — When creating an asset, Claude first renders and looks at the reference assets.
- **`P07`** — When validating, Claude renders 2+ references of the group beside it at the same scale.
- **`P08`** — A `kind:specials-set` is not validated directly.
- **`P09`** — Scaling a kit or pack starts with one factor for all of it, with `tools/import/scale.mjs`; models may take their own factor after that. `taaleiland.schaal` records each model's factor. No root node carries a scale (`R04`).

Importing a pack: `P09`, `P11`–`P15` and how a kit is brought onto the building grid are in `.claude/skills/import/SKILL.md`.

---

## 7. Variants

Which models sit together as one entry and which stand apart. Groups live in `catalog/data/asset_variants.json`, attached to the catalogue by `build-catalog.mjs`. A group exists for one of these reasons.

A model whose shape is exactly that of another in its kit is a colour version of it. It joins the group of the model it copies, or forms one with it.

| id | reason | shared | differs |
|---|---|---|---|
| `D08` | material | kind, size, shape | the material it is made of |
| `D09` | recolour | kind, size, shape, material | band |
| `D10` | size | kind, shape, material, band | extents, by redesign |
| `D11` | state | kind, material | a part moved, removed, filled or recoloured |
| `D12` | plural | kind, material, band | how many instances |
| `D13` | set | kit | a set and the pieces it is made of |

What holds of every group:

- **`V01`** — Its `kits` is one kit; a second only for the same artist, never across artists without the PO.
- **`V03`** — The more models of a kind, the more sit inside a group.
- **`V04`** — Reasons stack; the more and the wider, the sooner a model earns its own row.
- **`V05`** — A group is judged by how it reads, not by how far it measures.
- **`V06`** — A `D10` member is redesigned at that size: a longer ladder gains rungs.
- **`V08`** — The same reasons judge both ways: too alike is a dedupe, too far apart is its own row.
