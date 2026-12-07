# Asset style guide

Scope: items in the catalogue.

## 0. Reading the rules

For a model of a given kind, every rule on its ancestor kinds also applies.

**Tag fields**

| id | field | job | set |
|---|---|---|---|
| `F01` | `material` | what it is **made of** | closed, parented |
| `F02` | `kind` | what it **is** — form cohort | closed, hierarchical, **exactly one** |
| `F03` | `size` | rough bbox: `s` `m` `l` | closed, measured |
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
| `size:<s\|m\|l>` | models measured at that size |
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

**[F09] `special` in the counts.** `nmat` counts materials without `special`; `bands` counts bands without the `special` one. A `special` model is exempt from `G09`. The band a `special` reason names (`col,row`) passes every material palette (§5.1) of that model.

**[F10] Rules that live in the JSON.** Measures (§2.2) read `lint/measures.json`. Five tree checks read `lint/kinds.json` and `lint/materials.json`: size and tri budget (§2.3), kind → materials (§4.1), material palettes (§5.1) and kind bands (§5.2). For the tree checks:

- **Inheritance.** A field set on a kind or a material holds for everything under it; where a chain sets it more than once, only the deepest is read. Fields naming different materials all apply. Two exceptions: every `has` entry down the chain holds, and size limits come from one measure only (§2.3).
- **Coverage.** A band row passes when the model shows at least one band from the list. A list admitting `transparent` is not checked.
- **Exemptions** live in `lint/variables.json`, per check.
- **Each check reads only its own rows**, so §5.1 and §5.2 never widen or fault each other.

**Definitions**

| id | term | definition |
|---|---|---|
| `D01` | high | the bounding-box Y extent |
| `D02` | tri budget | `tpu`: tris per unit of footprint × height, each floored so a small model is not read as dense |
| `D03` | hooped container | `kind:obj-container-barrel \| kind:obj-container-bucket \| kind:obj-container-chest \| kind:obj-container-crate` |
| `D04` | variant group | models that read as one thing; `main` is the one shown |
| `D05` | longest | an object's largest extent |
| `D06` | grid part | `kind:str-part-floor-unit \| kind:str-part-wall-unit \| kind:str-part-roof-unit \| kind:str-part-frame \| kind:str-part-gate-gateway \| kind:str-part-door-doorway \| kind:str-part-corridor \| kind:str-part-floor \| kind:str-part-pillar \| kind:str-access-stairs \| kind:str-access-platform-deck \| kind:str-access-platform \| kind:str-access-ramp` |

**Colour bands.** `column,row` cell of the 16 × 4 grid of `kits/colormap.png`; names and cells are under `bands` at the top of `lint/materials.json`. Each band is a vertical gradient: UV 0 is its lightest end, 1 its darkest. Three exceptions, each set by a tool in `tools/import`:

- `twine` is a tile of 45° two-tone stripes for rope, u around the strand and v along it.
- `glass` carries one soft diagonal streak per piece (`glass-uv.mjs`).
- Cut log and stump ends carry growth rings around a darker pith (`end-grain.mjs`, `--up` for a stump top).

---

## 1. Global

**Golden rules** — the hardest rules, checked on every PR by `node lint/golden.mjs` straight from the workfiles. A broken rule fails the PR check. Values in `golden` in `lint/variables.json`.

- **`R01`** — No catalogue model's longest side is under 0.05. A smaller model is scaled up to 0.05 or rejected for `size`.
- **`R02`** — Every vertex normal is unit length, as the glTF validator reads it.
- **`R03`** — No triangle with corners in different colormap cells.
- **`R04`** — No scale on a root node: the size belongs in the geometry.
- **`R05`** — Every model has triangles.
- **`R06`** — The only texture is `Textures/colormap.png`.
- **`R07`** — No transparency: every material is opaque. `glass` and models with an animation clip (`animation`) are exempt.
- **`R08`** — No PBR factors: every material is metallic 0, roughness 1. `glass` is exempt.
- **`R09`** — One draw call per model. `glass`, `animation` and `tba` are exempt.
- **`R10`** — Every workfile has exactly one kind, a node of `lint/kinds.json`, and every tagged model has a workfile.
- **`R11`** — Every material tag is a node of `lint/materials.json`, and no model carries a material together with a subtype of it.

- **`I01`** — Chunky, caricatured; not thin, not primitive.
- **`I02`** — Few details, chamfered edges, rounded-soft.
- **`I05`** — Like its deepest kind in shape, colour and style.
- **`I06`** — No outline, unless the outline is a core feature (`P04`).

The measured global row `I01` lives in `lint/measures.json` (§2.2).

---

## 2. Geometry

Everything measured off the mesh: extents, counts, pivots, band counts.

`tag:plural` and `kind:set` are exempt, except from `G27` and `G28`.

### 2.1 Construction & placement

| id | when | except | subject | assert | value |
|---|---|---|---|---|---|
| `G01` | `*` | `tag:hero` | model | range | typically 8–16 flat pieces per full circle, up to 32 for specific kinds, where the model has a round cross-section |
| `G07` | `*` | — | `part:split node` | is | origin at the joint |
| `G28` | `*` | — | `backface` | max | above: 0.2% warning, 0.5% error; below: 0.5% warning, 5% error |

`node lint/sides.mjs [ids]` warns on a round loop over `sides.max` sides (`lint/variables.json`); `tag:hero` is left out, as in `G01`.

`G28` is the largest share of a model's silhouette that shows back faces, above the horizon and from straight below. A changed model may not grow any view's share by more than `backface.worse`. Limits in `backface` in `lint/variables.json`; `node lint/backface.mjs --help` says how it measures.

A held item may carry an empty root node named `grip`: placing that node on a character's `handslot.l` or `handslot.r` bone puts the item in the hand, the handle along the slot's +Y. The model's own origin stays grounded and centred.

`G04` (tri budget) is `tpu.max` in `lint/kinds.json` (§2.3); a `tag:hero` model gets twice the budget (`tpu.tagFactors` in `lint/variables.json`). `G05` and `G06` (grounded, centred) are in `lint/measures.json`.

### 2.2 Measures — in `lint/measures.json`

One row per rule that asserts on one recorded field of one model, with `F05` terms in `when` and `except`.

- **`G27`** — 0.005 is a hard floor: no part gets thinner and no fix aims below it. `thinneed` is `thin.min` on the kind in `lint/kinds.json` (per `F10`, 0.026 by default). `minTube` under `thinneed` is an error, `minWall` under it a warning, and `minWall` under 0.005 always an error.
- **`G13`** — Bands are capped at `bands.max` on the kind in `lint/kinds.json` (per `F10`, 5 by default). A kind raises it only where several colours define the thing itself.
- **`I01`** — `thickRel`, the model's thickness against the median of its kind, warns below 0.5, on leaf kinds only.

Run `node lint/measures.mjs [row ids]`; `--help` says how the fields are measured.

### 2.3 Size and budget

`kind:set`, `kind:str-building-tower-skyscraper`, `kind:str-building-military-castle` and `kind:str-access-platform-deck` are exempt. `tag:comp`, `tag:plural`, `tag:broken`, `tag:pickup` and `tag:piece` are exempt from the extents, and only `tag:plural` from the budget (`lint/variables.json`).

**Limits** sit on the kind in `lint/kinds.json` as `high.min`, `high.max`, `longest.min`, `longest.max` and `tpu.max` (`D02`), inherited per `F10`.

- A kind is held to one measure, `high` or `longest`: the nearest kind in its chain that sets either decides. Limits of the other measure come only from `defaults`.
- The `defaults` block is the fallback: `longest` and a `high.max` of 8. A kind's own `defaults` replace it for everything under that kind.
- Past a limit by no more than `warnBand` is a warning; further is an error.

**Scale.** A `scale-small` or `scale-big` model is held to its kind's `scale`: a number multiplies the kind's `high` and `longest` limits (not `tpu.max` or the `defaults`); an object gives the limits for that value. A kind refuses a value its `scale` does not set. The other attributes are offered on the kinds in `attributeKinds` in `lint/variables.json`.

**Kit size.** A kit with models in at least `kit.minKinds` kinds that set their own min and max gets a kit size: the median, over those kinds (small and big versions apart), of how far its models sit from the middle of their range. Past `kit.warn` is a warning, past `kit.error` an error. It is reported only: each model is still held to its kind's limits. A collection gets one kit size over all its kits.

**Setting limits.** Every kind with models sets a min and a max of its measure, on steps: 0.05 below 0.5, 0.1 from 0.5 to 1, 0.2 from 1 to 2, 0.5 from 2 up.

- One thing of a standard real-life size: the narrowest range that holds three quarters of its models; a single step when that range is wider than ×1.6.
- Any other object kind with ten or more models: the narrowest range, at least ×1.5 wide, that holds nine in ten of them.
- Mixed kinds and the rest: the range that holds all their models, at least ×1.5 wide.
- A `scale` value whose models do not fit the multiplied limits is set as limits of its own.

**`G33`** — Furniture a character uses is sized to the character, not to real life. The surface the character touches sits at this height, within 0.03, set with `tools/import/leg-stretch.mjs`:

| surface | height |
|---|---|
| seat: chair, stool, bench, desk chair, sofa, lounge chair, toilet | 0.20 |
| mattress top | 0.22 |
| coffee table top, bathtub rim | 0.25 |
| side table top, top of a railing | 0.30 |
| bar stool seat; dining table, desk, counter, sink or stove top | 0.35 |

A table top sits 0.15 above the seat that goes with it. Floor beds, bedrolls, loose bed covers, stair handrails, race-track rails and kerbs keep their own height.

Run `node lint/size.mjs` for extents and kit sizes, `node lint/tpu.mjs` for the tri budget.

### 2.4 Boxes and part counts

`tag:comp`, `tag:plural` and `kind:set` are exempt.

| id | when | except | subject | assert | value |
|---|---|---|---|---|---|
| `G16` | `D03` | — | `part:hoop` | range | 5–15% of longest, high |
| `G18` | `kind:obj-container-barrel` | — | `part:side plank` | range | 8–14 |
| `G20` | `kind:obj-container-barrel \| kind:obj-container-bucket` | — | `part:hoop` | max | 3 |
| `G23` | `kind:str-fixture-marker-flag \| kind:str-canopy \| kind:obj-transport-part` | — | `part:sail, canopy, canvas` | range | 0.01–0.05 thick |
| `G24` | `mat:textile-rope` | — | `part:cord` | min | 0.005 thick |
| `G25` | `mat:textile-rope` | — | `part:rope` | min | 0.025 thick |
| `G26` | `mat:textile-rope` | — | `part:cord, rope` | is | a closed strand; no flat strip or single-sided shell |

A cord is a thin line that ties, strings or hangs something light: a bowstring, necklace, fishing line. A rope carries load or binds: a guy line, rigging, railing, well rope, bell hanger, lashing, sack tie. Thick is face to face across the strand, in catalogue units.

---

## 3. Taxonomy

What a model *is*, before any material or colour question.

**The tiers.** Every kind sits at one of these, read off its depth in `lint/kinds.json`.

| tier | role | word form | test |
|---|---|---|---|
| root | domain | abbreviation | `obj` `str` `env` `set` `char` `sym` |
| root+1 | category | collective noun | "container", "flora" — you cannot hold one |
| root+2 | sub-category or kind | collective or singular | either |
| kind | is-a | singular noun | "a chest" |
| variant | one axis per parent | adjective or number | siblings differ on one thing only |

| id | when | except | subject | assert | value |
|---|---|---|---|---|---|
| `T01` | `*` | — | `kind` | is | the kind the glossary resolves the noun to; a noun not in the glossary takes the deepest leaf that fits; the parent is "other" |
| `T02` | `*` | — | `kind` | not | decided by kit of origin |
| `T03` | `*` | — | `tags` | is | the artist tag from the kit, only for artists with several kits adopted |
| `T04` | `tag:plural` | — | model | is | several instances of one thing in one model |
| `T05` | `mat:special` | — | `specialWhy` | not | empty |
| `T07` | `kind:str-building` | — | `storeys` | is | the storeys read from the model, in steps of 0.5; mandatory, and the only size a building is held to |
| `T08` | a new kind made by Claude | — | `kind` | is | a node holding 3 models from at least 3 kits, or 6 models from at least 2 kits, or at least 9 models. The PO may make a kind without these limits. A kind without models is deleted |
| `T09` | a variant split on shape | — | the parent | is | empty: the split is exhaustive. A split on kind may leave the parent holding the rest |
| `T10` | a word two kinds both answer to | — | the specialised `kind` | is | the qualified form (`warhammer`, `cookpot`); the generic one stays plain |
| `T11` | a model reading as two or more kinds from different nodes | — | `kind` | is | `set` |
| `T12` | a kind with `scale` in `lint/kinds.json` | — | `scale` | is | `scale-small` for a clearly smaller version (half, low, short, small), `scale-big` for a clearly bigger one (double, high, long, tall); none for the regular size. A new split on size is an attribute, not a kind |
| `T13` | `D06` in a kit of `lint/grid.json` | — | `grid` | is | its size on the building grid in steps of 0.5, as `grid-2x1` |
| `T14` | `kind:str-building` | — | `style` | is | one of `style-early-medieval`, `style-high-medieval`, `style-medieval`, `style-castle`, `style-classic`, `style-farmstead`, `style-modern`, `style-scifi`, `style-desert`, `style-other` |

- **`T06`** — A `tag:pickup` model is deliberately scaled differently when found and when collected, and is exempt from size rules.
- **`T07`** — Storeys read from door height, wall bands and floor lines; a room in the roof is half a step. Where they do not read, take the height against the kit's own storeyed buildings. Not on `comp`, `plural`, `pickup`, `broken` and `piece`.
- **`T13`** — Width × height for a wall, frame, gateway or doorway; width × depth, longest side first, for a floor, roof or corridor; only the height for a pillar (`grid-h1`); width × depth × height for stairs, platforms and ramps (`grid-1x1x1`). Half steps read `grid-0-5x1`. A model within 20% of the steps is stretched onto them with `tools/import/stretch.mjs`; only trims, eaves and log ends stick out past its cell, by at most 15%. None on corners, end caps and eaves. The floor, wall and roof units carry no `scale`.

---

## 4. Kind → materials

What a kind is made of. Colour follows from §5.

`kind:set` is exempt.

### 4.1 In `lint/kinds.json`

On the node of the kind, read per `F10`. Two fields:

```
mat.«material»: «subtype»       «material»   a material id
                                «subtype»    «material» or one under it,
                                             or a list of them, any one of which

has: [ «material», [«material», …] ]        a plain entry is required outright,
                                            a nested list is any one of them
```

`mat.` only asks a model that already carries the material to carry the right subtype. `has` asks for the material in the first place.

`lint/materials.json` says which tags count as under `«material»`, by its tree. The top nodes `mineral`, `plant`, `animal` and `polymer` only group and are never carried. `special` is held out of the check; `special-liquid`, `special-emissive`, `special-food` and `special-organic` are plain materials, not under `special`.

Run `node lint/mat.mjs`.

### 4.2 The rest

Parts, nouns and groups the catalogue does not record. Checked by eye.

| id | when | subject | assert | value |
|---|---|---|---|---|
| `M04` | `kind:obj-kitchenware-cookware & mat:metal` | model | is | paired variants, one `metal-steel` one `metal-iron-dark` |
| `M10` | `kind:obj-container-bag` | `part:fastener, closure` | is | `textile-rope`, `leather` |
| `M12` | `kind:obj-kitchenware-tableware-drinkware` mug, cup, tankard | `part:hoop, handle` | is | `metal-iron-mid`, `metal-iron-dark`, `metal-steel` |
| `M13` | `kind:obj-kitchenware-tableware-drinkware` cup, tankard | model | has | `wood:`, `ceramic` |
| `M15` | `kind:obj-equipment-weapon \| kind:obj-equipment-tool` | `part:handle` | is | `wood:`, `textile-cloth:` |
| `M16` | `kind:obj-equipment-weapon` | `part:strap` | is | `textile-cloth:`, `leather` |
| `M17` | `kind:obj-equipment-weapon \| kind:obj-equipment-tool \| kind:obj-equipment-armor-shield`, except `M18` fasteners | `part:grip, fastener, join` | is | `textile-cloth:`, `textile-rope`, `leather` |
| `M18` | `*` fastener joining `stone`, `bone`, `metal-steel` to `wood` | `part:fastener` | is | `leather` |
| `M21` | `kind:obj-equipment-apparel` belt, shoe, strap | model | has | `leather` |
| `M24` | `kind:obj-transport-part` | `part:sail` | is | `textile-cloth:` |
| `M25` | `kind:obj-transport-watercraft` | `mat:wood` | min | 2 |
| `M28` | `kind:obj-equipment-pocketitem-book` | `part:strap, band, binder, corner` | is | `leather`, `metal-iron-mid`, `metal-iron-dark`, `metal-steel` |
| `M32` | `*` sticks, unworked poles | model | is | `bark` |
| `M35` | `kind:str-part-roof` carrying `sienna` or `terracotta` | model | has | `ceramic:` |
| `M38` | `kind:str-part-wall \| kind:str-part-floor \| kind:obj-resource-stone` bricks | `mat:stone` | is | `stone-masonry-light`, `stone-masonry-mid`, `stone-masonry-dark` |

---

## 5. Subject → colour

Every row names the set of bands its subject may draw from. How rows combine: `F08`.

`kind:set` is exempt.

### 5.1 Material palettes

One row per material: the bands a model carrying it may draw from, as `bands` on the material's node in `lint/materials.json`, read per `F10`.

- `bands.«size»` on the same node wins over `bands` for a model of that size (glass at `size:s`).
- `palette.«material»` on a kind in `lint/kinds.json` adds bands to that material's own palette, not its subtypes', for that kind and below.
- Glass carries a subtype (`glass-clear`, `glass-tinted`, `glass-screen`, `glass-mirror`), except vessels, which carry `glass`. Lit lantern and lamp panes are `special-emissive`.

Run `node lint/palette.mjs`.

### 5.2 In `lint/kinds.json`

The bands a kind may draw from, on its node, read per `F10`. Two fields:

```
band.«material»: [ «band», … ]     holds for a model of the kind carrying «material»
band: [ «band», … ]                holds for every model of the kind
```

`band.«material»` says when the list applies, not which bands belong to that material. A list of lists, `[ [ «band», … ], … ]`, holds when every inner list holds.

Trees: `env-flora-tree`, `env-flora-tree-conifer` and `env-flora-tree-poplar` take `hunter`; `env-flora-tree-palm` takes `moss`.

Run `node lint/bands.mjs`.

### 5.3 The rest

Checked by eye. Each row names a noun the catalogue does not record, a `part:` the mesh does not label, `any`, or a condition beyond a band list.

| id | when | subject | assert | value |
|---|---|---|---|---|
| `B32` | `kind:obj-food` fish | model | is | `nickel`, `basalt`, `slate`, `azure`, `amber` |
| `B35` | `kind:obj-food-vegetable & !carrot & !pumpkin` | model | is | `moss` |
| `B37` | `kind:obj-food-grain & !wheat & !straw \| kind:obj-food-baked` | model | is | `tan`, `camel`, `chestnut` |
| `B38` | `kind:obj-food-grain` wheat, straw | model | is | `tan` |
| `B39` | `*` chocolate | model | is | `chestnut`, `bark` |
| `B40` | `kind:obj-equipment-weapon \| kind:obj-equipment-tool` | `part:wrapped grip, binding` | is | `taupe`, within UV 0.02–0.40 of the band |
| `B42` | `kind:obj-transport-watercraft & !sails` | `mat:textile` | is | `ivory`, `hunter`, `slate` |
| `B43` | `kind:obj-transport-part` sails \| `kind:str-canopy` canvas | `mat:textile` | is | `ivory`, striped `sienna` and `ivory` |
| `B46` | `kind:obj-equipment-pocketitem-scroll` | `part:text` | is | `slate` |
| `B47` | `kind:obj-equipment-pocketitem-scroll` | `part:accent` | is | `sienna`, `hunter`, `azure` |
| `B51` | `kind:env-flora & !kind:env-flora-tree \| kind:env-flora & kind:env-flora-tree-palm` | `part:stem, leaf` | is | `moss` |
| `B55` | `kind:env-fungi` | `part:cap` | is | `sienna`, `camel`, `ivory`, `taupe` |
| `B57` | `*` | `part:dried stalk` | is | `taupe` |
| `B58` | `*` | `part:flame, glow, light` | is | `amber`, with the lane's UV range not 0 |

**Shading.** `B59`–`B78` set light and dark inside a band. `tag:plural` is left out of all of them. "Detail stays" means each face keeps its own light and dark on top of the gradient. Set with `v-profile.mjs`, `flora-shade.mjs`, `roof-tone.mjs` and `ceramic-shade.mjs` in `tools/import`; their `--help` gives the options per row.

| id | when | part | shading |
|---|---|---|---|
| `B59` | `kind:env-flora-tree-conifer` | foliage | per tier, UV 0.08 at the top to 0.85 at its rim; undersides 0.92. A tier is foliage bounded by undersides |
| `B61` | `kind:env-flora-tree & !kind:env-flora-tree-conifer & !kind:env-flora-tree-palm` | foliage | as `B59`, per canopy blob, to 0.85 at its bottom |
| `B60` `B62` | the trees of `B59` and `B61` | trunk; for `B62` also branch | UV 0.80 where the foliage starts to 0.20 at the base |
| `B63` | `kind:env-terrain-rock` | rock | per piece, lighter at its top and darker at its bottom; detail stays |
| `B64` `B65` `B66` | `kind:str-building`; `kind:str-part-wall \| kind:str-barrier-wall`; `kind:obj-transport & !kind:obj-transport-part` | all | as `B63`, close to the piece's own lightest and darkest; undersides and covered spots stay |
| `B67` `B68` `B69` | `kind:str-part-roof`; `kind:str-barrier-fence`; `kind:str-part-door \| kind:str-part-frame \| kind:str-part-pillar \| kind:str-access-stairs` | all | as `B64`, except a piece whose darkest point is in its upper half, which stays as it was |
| `B70` `B74` | `kind:env-flora & !kind:env-flora-tree & !kind:env-flora-coral`; `kind:env-flora-tree-palm` | foliage, stem in `moss`, `hunter`; palm frond in `moss` | per piece, light at its top to dark at its bottom, undersides darkest; detail stays |
| `B71` | `kind:env-fungi`, except cut halves and slices | cap | light at the cap top to dark at its rim, undersides darkest; detail stays |
| `B72` | as `B71` | stem | dark under the cap to light at the base |
| `B73` | `kind:env-remains-deadwood` | bark | over the whole model, light at the top to dark at the base; detail stays |
| `B75` | `kind:env-flora-tree-palm` | trunk in `tan` | as `B60`; detail stays |
| `B76` | `kind:env-fauna-fish \| kind:env-fauna-starfish` | all | per piece, darker at its top and lighter at its bottom; detail stays |
| `B77` | `kind:str-part-roof`, and the roof of `kind:str-building` and `kind:str-canopy`, except sci-fi metal roofs | roof surface: the band seen most from above | one band and one gradient by roof type, below. Overrides `B64` and `B67` on the roof |
| `B78` | `kind:obj-container-pot` carrying `ceramic:` | the bands its ceramic tags name | shaded by facing: up lightest, sides in the middle, down darkest |

- **`B77`** — Band by roof type: ceramic `sienna`, wood `chestnut`, thatch `tan`, stone `taupe`, metal `nickel`, cloth its own. Pitched, cone and dome pieces run UV 0.15 at the top to 0.80 at the eave (thatch 0.25 to 0.70, metal 0.20 to 0.70, cloth 0.30 to 0.60); flat pieces 0.40; faces under the roof 0.90.
- **`B78`** — `ceramic-light` is `ivory`, `ceramic-mid` `terracotta`, `ceramic-dark` `sienna`; ranges in `ceramic.ranges` in `lint/variables.json`. Body colour by kind in `lint/kinds.json` (`band.ceramic`). `ivory` is free as a rim, band or stripe. A pot's other colours are files of their own, named after the pot and its colours (`jug-sienna`), in one `D09` group. Checked by `node lint/ceramic.mjs [ids]`.

---

## 6. Governance & process

Who assigns what:

- **`P01`** — Only the PO assigns `mat:special` and `tag:hero`.
- **`P02`** — When adding to the catalogue, Claude proposes `hero`.
- **`P03`** — Claude asks for `mat:special` only after a recolour and a kind or material change have both failed.
- **`P04`** — When an asset has an outline, Claude tells the PO.
- **`P05`** — A change that drops a kind below the `T08` numbers is flagged for the PO to decide. A kind already below them, with no change in its numbers, is not flagged or folded into its parent.

Making and validating:

- **`P06`** — When creating an asset, Claude first renders and looks at the reference assets.
- **`P07`** — When validating, Claude renders 2+ references of the group beside it at the same scale.
- **`P08`** — A `kind:set` is not validated directly.
- **`P09`** — Scaling a kit or pack starts with one factor for all of it, with `tools/import/scale.mjs`; models may take their own factor after that. `taaleiland.schaal` records each model's factor. No root node carries a scale (`R04`).

Importing a pack:

- **`P10`** — Building parts share one size system. They are `str-part` walls, floors, roofs, doors, windows, pillars, frames, corridors and gates, and `str-access` stairs, platforms and ramps.
  - A storey is 1.0 high and a wall tile 0.5, 1, 2 or 3 wide.
  - Each kit with walls or floors takes one width and one height factor for its building parts, on top of the kit factor: the height factor makes its doorway and window walls 1.0 high, the width factor makes its plain wall the nearest tile width. A kit without walls takes its floor tile and one factor.
  - The factors are in `lint/grid.json`, set with `scale.mjs --by <width>` and then `stretch.mjs --y <height / width>`. The kit's ladders, catwalks, decks, docks, railings and chimneys take them too, ladders the height factor alone.
  - Parts are then stretched onto the grid steps (`T13`).
  - A door opening is at least 0.4 wide and 0.8 high (`door-open.mjs`); a loose door that fits it is stretched to match.
  - A floor tile has a slab 0.05 thick (`floor-slab.mjs`); what stands on it keeps its own height, and a pit or block below or above the slab keeps the tile as it is.
- **`P11`–`P14`** — Source colours: 2, keep 2 (`P11`); 3–4, may drop 1 (`P12`); 5, may drop 2 (`P13`); 6 or more, keep at least 3 (`P14`).
- **`P15`** — Kits of one style whose source packs share units form a collection: a `catalog/data/manifest.js` row with `collection` (slug) and `kits`, plus `name` when it differs from the slug. Its kits start from one scale factor where their source units allow, and keep their own folders, model ids and manifest rows.
- **`P16`** — A catalogue model shows a thing at least 1.6 cm long in real life, the size of a die (`taalei-kit/dice`), the smallest allowed; a smaller thing, such as a piercing or a round pill, goes to reject with reason `size`.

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
- **`V07`** — For kinds wanting variety, `D08` and `D09` are made on purpose (`M04` is one).
- **`V08`** — The same reasons judge both ways: too alike is a dedupe, too far apart is its own row.

---

## Appendix

The kind tree is `lint/kinds.json`; each kind lists the `nouns` that resolve to it. A parent's nouns are those with no leaf yet. Match with the deepest reasonable tier: ground you walk on is `env-terrain-ground`, a rock set on it is `env-terrain-rock`.

Main:
`obj` = manufactured/portable thing
`env` = naturally occurring thing
`str` = constructed fixed thing

Other:
`char` = living or acting entity, incl. any obj it may equip, wear or carry
`set` = a mix of different things from different kinds
`sym` = abstract symbol or icon, not a thing in the world

