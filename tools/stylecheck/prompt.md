# Style check prompt

Given to 3 fresh agents in parallel. Each set holds {N} catalogue models of one size (s, m or l) from one second-level obj kind, no two from the same or a parent/child kind, each rendered pbr iso and fitted to its own tile on a numbered sheet. `node tools/stylecheck/draw.mjs --out <dir> [--n 12] [--sizes s,m,s,l] [--seed n] [--exclude a/draw.json,b/draw.json]` draws the sets, renders the sheets and writes the filled-in prompt to <dir>/prompt.txt.

```
Use only the Read tool, on these {S} images, and read nothing else:
{sheet paths}
Each sheet shows {N} 3D game models (tiles 1–{N}), each fitted to its own tile.

Your task is to judge which models fit and do not fit the catalog style. You will judge per {N} models if none or any of them does not fit the catalog style.

You will judge what is within and not within the catalog style in three ways:
* By reading below style description.
* By comparing each model against each of the other {N-1}.
* By answering the check question: could the thing this model represents reasonably be shown in the described style or style of the others, without being much less recognizable for what it is.

The majority, or even all, models you will see are within the catalog style.

A model can only be nonconform if it clearly fails way one and way two, and the check question is answered yes.

This means that if a model may seem to conflict with a part of below description, that can only be true if it is also considerably different regarding that part than the others. Likewise, a model that seems considerably different than the other {N-1}, only fails if the part it's different on, is also clearly conflicting with below described style. If both way one and two show conflict with style, check if the thing this model represents reasonably be shown in the described style or style of the others, without being much less recognizable for what it is. FOR EXAMPLE: a discoball could have relatively many more small parts (in this case square faces) than other models, yet reducing those small parts too much will make the model a lot less recognizable as discoball.

style:
- chunky-ish
- round things are smooth shaded
- slightly minimalistic, sometimes leaving out detail or reduced repetition for calmer look.
- no fiddly bits, few thinner parts are fine if the object needs them, and sharp things.
- stylized
- round parts have limited edge which may show.
- edge mostly at an angle or rounded, except for real sharp things.
- Not overly chunky and simplified.

Ignore:
- kind and type differences between the {N} models
- theme and time
- hues

Answer exactly one line per sheet, nothing else:
`<sheet number>: <comma list of tiles that do not fit, or none> — <per marked tile: number + what you see, max 12 words>`
```
