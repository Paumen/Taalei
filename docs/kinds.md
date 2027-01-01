# Kinds

The one source for how the kind tree works, how it may change, and how a model gets its kind. Other files point here and do not restate these rules.

A kind says what a model *is*, before any material or colour question.

## 1. Where things live

| what | where |
|---|---|
| the tree, with the lint limits per kind | `lint/kinds.json` |
| per kind: its description and its models | `catalog/data/tags.json`, rows of type `kind` |
| display names | `catalog/data/kind-display.json` |
| icons of the top-level kinds | `catalog/app/kind-icons.js` |
| every tree change made so far | `tools/kinds/moves.json` |

A kind's **description** in `catalog/data/tags.json` is its membership rule: it says what the kind may hold, and "Not:" says what it may not. It states the rule, not the members; the `models` list is the membership.

## 2. How the tree works

- A kind's id is its path: the parent is the id minus its last segment, and each level adds exactly one segment without a hyphen. `catalog/tools/kinds.mjs` throws otherwise, and on an id that appears twice.
- Every rule on a kind also holds for the kinds under it; the deepest one is read.
- A parent holds what fits none of its children: it is "other" (`T01`).
- `specials-set` holds models made of two or more kinds of thing (`T11`).
- `specials-shared` holds models that other catalogue models reuse (fitted hardware pieces, smoke columns). It goes before `T01`.
- `sweep` is a holding kind for models still to be sorted. It is not a destination.
- **`R10`** — Every workfile has exactly one kind, a node of the tree. Checked by `lint/golden.mjs`.
- **`R12`** — Every kind has a workfile in it or in a kind under it. Checked by `lint/golden.mjs`.

## 3. Giving a model its kind

| id | rule |
|---|---|
| `T01` | The kind is the deepest leaf that fits: ground you walk on is `nature-terrain-ground`, a rock set on it is `nature-rock`. |
| `T02` | The kind is never decided by the kit a model comes from. |
| `T10` | Where two kinds both answer to one word, the specialised kind takes the qualified form (`warhammer`, `cookpot`); the generic one stays plain. |
| `T11` | A model holding things of two or more kinds is a `specials-set`. |

- **Read the description.** A model goes where the description of the kind, and of every kind above it, lets it in.
- **A name is not a kind.** A pack's "stage" is a construction site, its "tent" may be a market canopy. A render settles it.
- **`T11`** — A set holds different things: a stall with benches and crates, a mine entrance with rocks and a cart, a table laid with plates. Several of one thing, even in other shapes or colours (graves, pins, stumps, dice, a row of stalls), is not a set: it keeps that thing's kind with `tag:plural`. A thing on its own base, stand or holder is that one thing, not a set.
- **No kind fits.** Move the model to a better fit. When none fits, propose a new kind if similar models from other kits would join it; otherwise take the parent kind. Where two or three models still fit no kind clearly, put them to the PO in one question rather than guessing each.

### Top-level tests

A model enters a top-level kind, or any kind under it, only if it passes that kind's tests.

| id | kind | rule |
|---|---|---|
| `T19` | `infra-vehicle` | It is a vehicle. |
| `T20` | `infra`, except `infra-vehicle` | It is fixed physical infrastructure. |
| `T21` | `handheldtool`, except `handheldtool-weapon-munition` | It has a grip. |
| `T22` | `handheldtool`, except `handheldtool-weapon-munition` | It is at least twice as long as a Taalei character's hand. |
| `T24` | `householdfurnishing` | It is a household item. |
| `T25` | `householdfurnishing` | In the real world, most things of its kind are in a house. |
| `T26` | `building` | It is fixed. |

### Building tests

Things in and on a building split by these tests:

- **Structure** (`building-part`): if you remove it, the building fails or is open to the weather.
- **Fixed** (`building-part-fixture`): in a typical Dutch home, it stays when you move house, and removing it takes tools.

## 4. Changing the tree

| id | rule |
|---|---|
| `T08` | A new kind made by Claude holds 3 models from at least 3 kits, or 6 models from at least 2 kits, or at least 9 models. The PO may make a kind without these limits. A kind without models is deleted. A change that drops a kind below these numbers is flagged for the PO to decide; a kind already below them, with no change in its numbers, is not flagged or folded into its parent. |
| `T09` | A split on shape is exhaustive: the parent is left empty. A split on kind may leave the parent holding the rest. |

- **Kind splits** — A kind split on material (wood/metal), state (open/closed) or size (big/small) is perfectly fine. A size split may also be an attribute (`T12` in the style guide).
- A proposal to the PO for a new kind goes on a review page of its own, never with other changes (review skill).
- A new or changed kind gets a description that states its membership rule.

### Top-level kinds

`specials` holds `specials-set`, `specials-symbol` and `specials-shared`. It is not a real kind: the rules below do not hold for it, and the catalogue hides it by default, as it does `container`, `nondurable-food` and `nature`. Its id is not `special`, because a material has that id.

| id | rule |
|---|---|
| `T15` | A new top-level kind holds at least 200 models. |
| `T16` | An existing top-level kind holds at least 120 models. |
| `T17` | A top-level kind has at least 2 and at most 10 children, preferably 3 to 6. |
| `T18` | A child of a top-level kind holds at least 2% of the models of its top-level kind, preferably more than 5%. |

### Tools

- `node tools/kinds/assign.mjs kit/model=kind [...]` gives models another kind.
- `node tools/kinds/move.mjs old=new [...] [rules:from=to] [hoist:id] [drop:id] [--write]` moves, renames or drops kind branches. It renames the ids in every tracked text file outside `kits/`, keeps the lint rules a branch would lose, and logs to `tools/kinds/moves.json`. Without `--write` it only prints the plan.
- `node tools/kinds/check.mjs snap <file>` before and `diff <file>` after a tree change lists models whose lint findings or rules changed.
- After either tool: `node catalog/tools/build-catalog.mjs`, `node catalog/tools/build-thumbs.mjs`, `node lint/golden.mjs`.

## 5. Open points

Left as found; each needs a PO decision.

- **Top-level kind without a rule.** `infra` has no description. `infra-barrier` only lists leftover examples.
- **`portable` is under the top-level limits.** It holds 99 models; `T15` and `T16` ask for 200 and 120.
