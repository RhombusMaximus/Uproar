# Door mapping and animation

`tools/door_slots.json` contains 55 hand-reviewed pedestrian doors across the 37
building sprites. Each has a stable ID, source-pixel aperture bounds, facade
shear, `kind: door`, `openable`, and a `street` classification. Forty-four are
street entrances; eleven are rooftop, balcony or upper-floor doors and never
spawn street pedestrians.

`tools/prep_assets.py` copies the records into the generated building manifest.
Runtime conversion shares `UproarWindows.fromSource` with windows while keeping
`kind` and street identity intact.

Doors use the same 18-tick open / 24-tick close deterministic motion as windows,
but `doorLeafBox` slides the leaf sideways within the clipped aperture. Rendering
places an opaque recess behind the leaf and restores the fixed outer frame last.

Street doors open when GROM or a civilian is near their projected approach point.
A seeded per-door cycle lets civilians enter or step back out, with `entered` and
`exited` counters for QA. Elevated doors only react to GROM while he is climbing
or on that building's roof.

Verification:

- `node tools/test_doors.js` — identity, stable hashes, approach projection,
  leaf motion, timing, all 55 records and street/elevated classification.
- Natural-input browser walk to a street door → fully open → walk away → closed,
  with recorded civilian entry/exit events and zero browser errors.
- `python3 tools/render_window_slots.py <output.png>` overlays windows in
  yellow/cyan and doors in magenta for corpus review.
