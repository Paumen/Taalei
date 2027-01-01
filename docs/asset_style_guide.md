# Asset style guide

What a catalogue model has to be: tags, sizes, materials and colours. How it should look is in `docs/style_brief.md` (`S1`–`S6`).

## 0. How to read this

- **A lint holds the numbers, this guide holds the rule.** Limits, exempt tags and excepted models are in `lint/*.json`. `node lint/kind-rules.mjs <kind | kit/model> [tags]` prints them for one kind: run it before making or changing a model.
- **A clean lint is not proof.** *Misses* says what a lint lets through. The rule as written here still holds there, and is checked by eye.
- **Before you loosen a limit or fix a finding, read why the rule is there.** The fix has to serve that reason, not just clear the finding.
- A rule on a kind or a material also holds for everything under it; the deepest one that sets a value counts.
- Sets (`specials-set`) are left out of most rules, `plural` models of the measured ones. Golden rules, `G27` and `G28` hold for both.

**Colour bands.** A model takes its colours from `kits/colormap.png`, 16 × 4 cells. A band is one cell; names and cells are at the top of `lint/materials.json`. Each band runs from light (UV 0) to dark (UV 1). On `amber`, paint and gold sit in the lightest two thirds; the darkest third is burnt orange, for glow. Three exceptions, each set by a tool in `tools/import`:

- `twine` is a tile of two-tone stripes for rope, u around the strand and v along it (`twine-uv.mjs`).
- `glass` carries one soft diagonal streak per piece (`glass-uv.mjs`).
- Cut log and stump ends carry growth rings around a darker pith (`end-grain.mjs`, `--up` for a stump top).

---

## 1. Golden rules

The hardest rules: they keep models usable. `node lint/golden.mjs` checks them on every PR, and a broken one fails it. Values are in `golden` in `lint/variables.json`.

- **`R01`** — No model's longest side is under 0.05. A smaller model is scaled up to 0.05 or rejected for `size`. A thing under 1.6 cm in real life, smaller than a die (`taalei-kit/dice`), is rejected. `specials-shared` is exempt.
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

Two more for every model, by eye:

- **`I05`** — It is like its deepest kind in shape, colour and style; what sets its type apart stays (`S2`).
- **`I06`** — It has no outline, unless the outline is a core feature. Claude tells the PO when a model has one.

---

## 2. Shape and size

### 2.1 Shape

- **`G01` Round parts have few sides but read round** (`S5`). Typically 8–16 sides per full circle, shaded smooth; up to 32 for specific kinds. `hero` is free.\
  Check: `sides`, over 32 only. *Misses:* 17–32 sides on a kind that doesn't need them, and round parts that read angular.
- **`G28` No back faces in sight**, since they show as holes or wrong surfaces. Seen from above counts strictest, from straight below looser. A change may not make any view clearly worse.\
  Check: `backface`. *Misses:* back faces seen only from angles between its 16 views from above and one from below.
- **`G05` `G06` A model stands on the ground, centred on its origin**, so it lands where it is placed. Parts that join to others, such as walls, roofs, fences and routes, need not be centred.\
  Check: `measures`.
- **Few repeats** (`S3`): a barrel has 8–14 side planks, a barrel or bucket at most 3 hoops. By eye; not for `comp` and `plural`. `G19` and `G32` cap a barrel's triangles in `measures`.

### 2.2 Thickness

- **`G27` Nothing is thin enough to look fragile** (`S4b`). 0.005 is a hard floor: no part gets thinner and no fix aims below it. Sticks and tubes have a higher minimum per kind (`thin.min`). Excepted because the part is thin by nature: the ropes and cords of `mint/garden-swing-wood` and `taalei-kit/paper-lantern`, the strings of `taalei-kit/newtons-cradle`. `sq-pool/changing-stall` is excepted for its fitted steel handle.\
  Check: `measures`. Past the minimum, thicker is no better.
- **`G34` Glasses and cups stay thin-walled**, so they don't read as heavy blocks (`S4b`). Goblets may be thickest, then stemware.\
  Check: `measures`. *Misses:* a thin stem under a thick wall, and any model holding a drink, since the drink reads as wall.
- **`I01` A model far thinner than its kind may have parts that are too thin** (`S4b`). It is a pointer, not a fault.\
  Check: `measures`. *Misses:* kinds with other kinds under them, and kinds with fewer than 8 models.

### 2.3 Triangles

**Detail is in line with the catalogue, and models stay light.** `tpu` is triangles per unit of footprint × height, floored so a small model is not read as dense. Each kind has a budget, and there is a cap on the total. `hero` gets twice both.\
Check: `tpu`. *Misses:* a model with too many small parts at a normal count (`S2`, `S3`).

### 2.4 Size

**Things of one kind are about one size, so models from different kits fit together.** Each kind has a range for its height or its longest side. A clearly smaller or bigger version is tagged `scale-small` or `scale-big` and held to its own range. `comp`, `plural`, `broken`, `pickup` and `piece` have no range: they are not one whole thing at world size. Nor do sets, skyscrapers and platform decks (`exemptKinds` in `lint/variables.json`). A `pickup` is scaled differently on purpose, when found and when collected.\
Check: `size`, which also reports a whole kit that is off. *Misses:* a model inside a wide range that is still wrong beside its peers.

**Setting a range.** Every other kind with models sets a min and a max, on steps: 0.05 below 0.5, 0.1 from 0.5 to 1, 0.2 from 1 to 2, 0.5 from 2 up.

- One thing of a standard real-life size: the narrowest range that holds three quarters of its models; a single step when that range is wider than ×1.6.
- Any other object kind with ten or more models: the narrowest range, at least ×1.5 wide, that holds nine in ten of them.
- Mixed kinds and the rest: the range that holds all their models, at least ×1.5 wide.
- A `scale` value whose models do not fit the multiplied limits gets limits of its own.

**`G33` Furniture a character uses is sized to the character, not to real life.** So the surface the character touches has a fixed height per kind: seats, mattresses, table and desk tops, counters, sinks, stoves, bath rims. Don't scale furniture to real proportions, and don't raise the height to fit a model: move the surface with `tools/import/leg-stretch.mjs`.

- A table top sits 0.15 above the seat that goes with it. The top of a railing is at 0.30.
- These keep their own height: floor beds, bedrolls, loose bed covers, stair handrails, race-track rails, kerbs, folded chairs, sloping market tables and urinals.

Check: `surface`, within 0.03. *Misses:* railings, and models it leaves out by tag, such as `mounted`, `scale-small` and `scale-big`.

**`G35` The character is the base every other size is read against.** Measured on the Taalei and KayKit characters, standing, without headgear:

| measure | value |
|---|---|
| height | 0.70 (0.65–0.70), about 2 heads |
| head: high × wide × deep | 0.33 × 0.33 × 0.31 |
| chin; shoulder; hip joint; knee | 0.35; 0.335; 0.16; 0.09 |
| torso wide × deep | 0.24–0.31 × 0.21–0.25 |
| leg wide × deep; foot long | 0.065 × 0.065; 0.125 |
| arm long, shoulder to fist end; arm span | 0.23; 0.59 |
| forearm thick | 0.065–0.08 |
| fist: long × high × deep; centre, arms hanging | 0.07 × 0.08 × 0.08; 0.13 |
| seat to top of head; top of head on a 0.20 seat | 0.58; 0.78 |

A grip the fist closes around is 0.03–0.05 thick, as on the KayKit weapons.

**Against real life**, as a rule of thumb:

| real-life thing | factor |
|---|---|
| tiny, up to about 3 cm: die, coin | × 3 |
| headgear and things worn on the head | × 1.5 |
| character, furniture, doors, long tools | × 0.5 |
| large, 4–6 m: car, small boat, cargo container | × 0.3 |
| huge, from about 8 m: tree, plane, ship, street light | × 0.2 |

**Animals** line up with each other and with the rest. Within about 5% is good.

- Land mammals: take the real back height and the length from nose to rump, without tail, antlers or raised neck. Real size is √(back height × length) in metres; model size, measured the same way, is 0.53 × real size^0.6. A sitting animal takes the factor of its standing kind.\
  Model back height: elephant 0.9–1.1; horse 0.65; cow 0.6; deer, lion, bear 0.5; sheep, pig, wolf 0.4; fox, small dog, cat 0.15–0.3.
- Sea mammals go by full length, all other animals by their longest real side in the pose they have, fins and tail included: model length is 0.575 × metres^0.6.\
  Whale 2.8–3.45; great white shark 1.3–1.55; dolphin 1.0–1.1; sea turtle, swan 0.55–0.7; duck, lobster 0.35–0.4; chicken, crab 0.25–0.3; songbird 0.15–0.2; frog 0.1–0.13.
- A giant monster version takes `scale-big`.

**`P10` Building parts share one size system, so parts of different kits fit.** They are building-part walls, floors, roofs, doors, windows, pillars, frames, corridors and gates, and stairs, platforms and ramps.

- A storey is 1.0 high and a wall tile 0.5, 1, 2 or 3 wide. Parts sit on the grid steps (`T13`).
- A door opening is at least 0.4 wide and 0.8 high; a loose door fits it.
- A floor tile has a slab 0.05 thick; what stands on it keeps its own height, and a pit or block below or above the slab keeps the tile as it is.

Check: `tags`, for the grid size only. *Misses:* door openings and floor slabs.

---

## 3. Tags

The kind tree and how a model gets its kind: `docs/kinds.md`. What each flag means: its description in `catalog/data/tags.json`.

- A model has one kind, its materials (never the top groups `mineral`, `plant`, `animal` or `polymer`), and flags and themes where they fit. Artist tags come from the kit, for every artist who is known. Of each attribute (`storeys`, `style`, `grid`, `scale`) it has at most one value.
- **`T05`** — `special` exempts a model from colour rules, so each use records its bands and why, under `reasons` of the tag in `catalog/data/tags.json`. Check: `tags`.
- **`T07`** — A whole building carries its `storeys`, in steps of 0.5. It is the only size a building is held to. Read it from door height, wall bands and floor lines; a room in the roof is half a step. Where they do not read, take the height against the kit's own storeyed buildings. Not on `comp`, `plural`, `pickup`, `broken` and `piece`. The build stops on a missing one; whether the number is right is checked by eye.
- **`T12`** — `scale-small` is a clearly smaller version (half, low, short, small), `scale-big` a clearly bigger one (double, high, long, tall); none for the regular size. Only on kinds that set `scale`. A new split on size may be an attribute as well as a kind.
- **`T13`** — A model of a kind with `grid` in `lint/kinds.json`, in a kit of `lint/grid.json`, carries its size on the building grid in steps of 0.5, half steps as `grid-0-5x1`. Width × height for a wall, frame, gateway or doorway; width × depth, longest side first, for a floor, roof or corridor; only the height for a pillar (`grid-h1`); width × depth × height for stairs, platforms and ramps (`grid-1x1x1`). A model within 20% of the steps sits on them; only trims, eaves and log ends stick out past its cell, by at most 15%. None on corners, end caps and eaves. The floor, wall and roof units carry no `scale`. Check: `tags`, the size within 20% only.
- **`T14`** — A whole building carries one `style` of those in `catalog/data/tags.json`. The build stops on a missing one.

---

## 4. Materials

### 4.1 What a kind is made of

**Models of one kind are made of the same things, so they read as one family** (`I05`). A kind may ask for a material, or for one subtype of it. Most are in `lint/kinds.json`.\
Check: `mat`. *Misses:* a model with two subtypes of a material passes when one of them is right. Every part has to be.

These are checked by eye:

- **Grips and handles** of weapons and tools: a handle is wood or cloth. A grip, fastener or join is cloth, rope or leather, on shields too. A strap on a weapon is cloth or leather.
- **A fastener** joining stone, bone or steel to wood is leather, on any model.
- **Bags** close with rope or leather. **Belts, shoes and straps** that are worn are leather. **Boat sails** are cloth.
- **Book** straps, bands, binders and corners are leather, iron or steel.
- **Cups** are wood or ceramic.
- **Sticks and unworked poles** are `bark`.
- **Roofs** in `sienna` or `terracotta` are ceramic.
- **Bricks** in walls, floors and brick piles are masonry stone (`stone-masonry-*`).

### 4.2 See-through glass

Glass you can see through is tagged `glass-transparent`, whatever the model; opaque glass uses the `glass` band.

- **`G36`** — Only kinds where what is inside the glass is worth seeing may have it: `seethrough` in `lint/kinds.json`. Check: `measures`.
- It is a part of its own named `glass`, a child of the part it sits on so it moves along in an animation, with one shared material. Set with `tools/import/see-through.mjs`. Check: `glass`.
- *Misses:* double sided only where the back of a pane can be seen past everything else, from any side the model shows, its open doors and lids included; single everywhere else, closed panes and bottles too. What was hidden now shows: liquid is a body of its own with a flat top, and nothing inside is cut open.

### 4.3 Glow

The parts of a `special-emissive` model that give light have a material of their own, named `glow`, so they keep their `amber` in the dark. Amber that is paint, not light, stays on the shared material. Set with `tools/import/glow.mjs`.\
Check: `glow`. *Misses:* whether the right parts glow.

---

## 5. Colours

### 5.1 A material has its own colours

**Each part takes a colour of its own material, so materials read apart and look the same across the catalogue** (`S6`). The bands per material are in `lint/materials.json`; a size or a kind can change them.\
Check: `palette` and `colours`. Both can pass a wrong colour. *Misses:*

- `palette` passes a material when one band on the model fits it, even if the part itself has another colour.
- `colours` passes a colour when any material on the model allows it: a wooden part in the colour of the leather passes. It skips colours on less than 6% of the surface, animals, characters, and `slate` or `nickel` on a model with plastic.

So look at each part: is its colour one of its own material?

Glass carries a subtype (`glass-clear`, `glass-transparent`, `glass-tinted`, `glass-screen`, `glass-mirror`), except opaque vessels, which carry `glass`. Lit lantern and lamp panes are `special-emissive`.

### 5.2 A kind can narrow them

**Some kinds have set colours, so their models read as one family** (`I05`): `band` in `lint/kinds.json`.\
Check: `bands`. *Misses:* it passes when one band on the model fits. Every part the rule is about has to fit.

### 5.3 Few colours

**An object has few colours, and no colour without a reason** (`S6`). So the number of bands is capped, by how many materials a model has, its size and its kind (`G11`–`G17`, `G30`). A kind gets a higher cap only where several colours define the thing itself. `G09` asks for at least one material. `G31` keeps `taupe-dark` off small models, except for soil.\
Check: `measures`. *Misses:* too few colours, and a colour that adds nothing.

### 5.4 By eye

- **Wrapped grips and bindings** on weapons and tools take the colour of their material: `twine` for rope, `bark` for leather, the light part of `taupe` (UV 0.02–0.40) for cloth.
- **Rope** is `twine`, with its stripes showing. `twine` checks that a rope model has some; not that every rope part does.
- **Chocolate** is `chestnut` or `bark`.
- **Boats**: textile other than sails is `ivory`, `hunter` or `slate`.
- **Canopies**: canvas is `ivory`, or striped `sienna` and `ivory`.
- **Scrolls**: text is `slate`, an accent `sienna`, `hunter` or `azure`.
- **Plants and palms**: stem and leaf are `moss`. Other trees are not held to this. A dried stalk is `taupe` on any model.
- **Mushrooms**: the cap is `sienna`, `camel`, `ivory` or `taupe`.
- **Fire and light** are `amber`, never one flat tone. Fire, embers and lava use the whole band: lightest at the base or heart, burnt orange at the tip or rim. Lamps, panes, screens and signs stay in UV 0–0.42, lightest at the top. A carved pumpkin has light faces and burnt orange cut edges. The glow on rock beside lava is `sienna`.

### 5.5 Light and dark inside a colour

**Colours run from light to dark, so a model doesn't read flat** (`S6`). For the things below the direction is set; `plural` models are left out. The tool named sets it; its `--help` has the values. Each face keeps its own light and dark on top of the gradient, except on trees other than palms, mushroom stems and pots.\
Check: `flat`, and `ceramic` for pots. *Misses:* `flat` passes when one colour on the model has a gradient, and only pots are checked for direction.

- **Light at the top, dark at the bottom**, per piece: rocks, buildings, walls, vehicles, roofs, fences, doors, stilts, pillars and stairs (`v-profile.mjs`). Except on rocks, undersides and covered spots stay as they are. On roofs, fences, doors, stilts, pillars and stairs, a piece that is darkest in its upper half stays as it was.
- **Plants and palm fronds** (`flora-shade.mjs`): light at the top, undersides darkest. Coral is left out.
- **Trees** (`part-shade.mjs`; palm trunks `flora-shade.mjs`): foliage light at the top to dark at its rim, undersides darkest (UV 0.92); per tier on a conifer, per canopy blob on others. A tier is foliage bounded by undersides. The trunk runs the other way, dark where the foliage starts and light at the base; palm trunks too, and branches except on conifers.
- **Mushrooms** (`flora-shade.mjs`): cap light at the top, dark at the rim, undersides darkest; stem dark under the cap, light at the base. Not on cut halves and slices.
- **Deadwood** (`flora-shade.mjs`): bark, one gradient over the whole model.
- **Fish and starfish** (`v-profile.mjs`): the other way round, darker on top, lighter below.
- **Roof surfaces** (`roof-tone.mjs`), of buildings and canopies too, have one band by type: ceramic `sienna`, wood `chestnut`, thatch `tan`, stone `taupe`, metal `nickel`, cloth its own. Pitched, cone and dome roofs run light at the top to dark at the eave, flat ones take one tone, faces under the roof are darkest. This goes before the rules above. Sci-fi metal roofs are left out.
- **Ceramic pots** (`ceramic-shade.mjs`) are shaded by facing: up lightest, sides in the middle, down darkest. `ceramic-light` is `ivory`, `ceramic-mid` `terracotta`, `ceramic-dark` `sienna`. `ivory` is free as a rim, band or stripe. A pot's other colours are files of their own, in one recolour group, named with a letter or number and no colour (`jug-b`).

---

## 6. Making and checking

- **`P06`** — Before making a model, render and look at the reference models.
- **`P07`** — To judge a model, render at least two others of its group beside it, at the same scale.
- A set (`specials-set`) is not validated directly.

Importing a pack and scaling a kit: `.claude/skills/import/SKILL.md`.

---

## 7. Variants

Models that read as one thing sit together as one entry, in `catalog/data/asset_variants.json`; its `main` is the one shown. A group has one or more of these reasons; the more and the wider they are, the sooner a model earns its own row:

- **`D08` material** or **`D09` recolour**: same kind, size and shape, in another material or only another band. A model with exactly the shape of another in its kit always is one of these. Check: `tags`, for one kind per group.
- **Size**: same kind, shape, material and band, redesigned at that size: a longer ladder gains rungs.
- **State**: same kind and material, with a part moved, removed, filled or recoloured.
- **Plural**: same kind, material and band, another number of them.
- **Set**: a set and the pieces it is made of, from one kit.

A group is from one kit; from a second only by the same artist, never across artists without the PO. It is judged by how it reads, not by how far it measures. Too alike is a duplicate, too far apart is its own row. The more models a kind has, the more of them sit inside a group.
