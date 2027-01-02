# Importing a pack

`import.mjs` turns source models into workfiles; `add-to-catalog.mjs` writes
what the catalogue reads about them. Both read one config per pack:

    node tools/import/import.mjs <kit>.json
    node tools/import/add-to-catalog.mjs <kit>.json

`add-to-catalog.mjs` replaces the tags of the config's models, so it can be run
again. With `--off-tbd` it only takes the models off `catalog/build/tbd.json` and
deletes their copies in `kits/tbd`.

A config is a JSON object:

- `kit`: workfile folder and catalogue slug.
- `map`: the `BRONKITS` folder the source models come from; `bron`: the pack name
  written into each model.
- `colormap: true`: for packs already on the catalogue's colour map. Each model is
  read from `kits/tbd/<map>/<bron>.glb`; shape, normals, colours and shading stay
  as they are, parts are merged into one draw call, and a plain glass material
  goes to the `glass` band. Models with see-through parts keep them and need tag
  `glass-transparent`. Of the other options only `schaal` and `factor` count.
- `url`, `licenseLabel`, `note`: the manifest row; `licentie`: a licence file
  copied to the kit's `LICENSE.txt`.
- `monsters`: how many points of the texture each triangle reads, 1 to 7
  (1 by default, the centre); with more, the band most points fall in wins.
- `cuts`: texture v values where the source texture changes colour; each
  triangle crossing one is cut along it, so a colour edge inside a source
  triangle stays a clean edge.
- `schaal`: the pack's scale; `drempel`: the angle in degrees below which faces
  share a smoothed normal.
- `banden`: source colour (`"r,g,b"`) → band.
- `texturen`: texture name a material asks for → file the pack carries; anything
  but a PNG is converted on read.
  A pack's `texture-map.json` wins over both, as on the TBD tab.
  A texture name found in several folders is taken from the model's own folder.
- `modellen`: a row per model with `bron` (source name), `naam` (workfile name),
  `kind`, `materialen`, `vlaggen`, `attributen`, `themas`, and optionally its own
  `banden` and a `factor` on top of the pack's scale where the import skill's
  building grid names one. `vlakken: true` gives each flat face, a run of triangles sharing
  edges in one plane, the band covering most of its area, for textured sources
  whose detail would otherwise split big triangles into stray colours. Each flat
  face of one band covering over 0.5% of the surface also takes one normal (and,
  with `baked`, one tone): grown from its largest triangle over shared corners
  (decimated sources have T-junctions), within 0.5% of the model's size from that
  plane; slivers under a tenth of its area may tilt up to about 6°, so a face
  warped where a knob sat still reads as one.
  `eilanden: <share>` gives every patch of one band, triangles sharing edges,
  whose area is under that share of the model's surface the band it borders
  most, so texture noise does not leave flecks.
- A band in `banden` may carry a tone, `nickel+0.3` or `slate-0.2`: the UV moves
  that far towards the dark or light end of the band, so two source greys can
  share one band and still read apart.
- `verloop`: for sources whose texture paints each part as a vertical gradient
  strip (Kenney 2.1 kits), how far the strip's light-to-dark position moves the
  UV within the band, per corner, so the gradient carries over; 0 by default.
  `verloopRijen` is the number of strip rows in the texture (4 by default).
  A row may set its own `verloop`.
- `baked`: for textured sources with baked light and shadow, how far the
  texture's lightness at each corner, against the mean of its band, moves the
  UV within the band, on top of the shading by facing; 0 by default. A row may
  set its own.
- `bronnormalen`: bands, such as `["sienna", "ivory"]`, whose shading follows the
  source's own normals instead of normals rebuilt at `drempel`; for soft parts of
  decimated sources, whose rebuilt normals show the triangles. `true` for every
  band. A row may set its own.
- `binnenstebuiten: false` skips turning faces that a ray test reads as inside
  out; for sources whose own normals are right and whose parts overlap, where
  the ray test flips good faces. A row may set its own.
- `sourceWinding: true` keeps the source's corner order instead of turning each
  triangle to its source normals; for closed sources whose smoothed normals point
  away from thin slivers. Set it with `binnenstebuiten: false`. A row may set its own.
- `glb`: a row's own source glb, read in place of the pack's model (path from
  the config file); the pack's `texture-map.json` is skipped for it. Made by
  `colour-areas.py` for textured sources whose painted colour borders ignore the
  mesh edges: `python3 tools/import/colour-areas.py <source.glb>
  <colours.png> <out.glb> ['{"aandeel": 0.00005}']`. `colours.png` is the
  source texture reduced to flat colours (one per band). The tool blurs each
  colour lightly (`sigma`, px), merges patches under `aandeel` of the model's
  surface into their neighbour, traces the outlines (`eps`, px), cuts each
  triangle along them on the original surface, and gives every piece one flat
  colour. Neighbouring triangles share every cut point, so no gaps open.
  Needs `pip install opencv-python-headless shapely pygltflib`.
- `varianten`: groups of `leden` (workfile names) with a `type`, `detail-variant`
  when left out.

Per model the tool merges the source primitives into one draw call, reads a
band per triangle from the source colour, recomputes vertex normals with faces
joining below the threshold, and writes the UV into that band's cell of
`kits/colormap.png`, light at the top of the gradient and dark at the bottom.
The scale is built into the geometry; the node carries only the translation that
grounds and centres the model.
