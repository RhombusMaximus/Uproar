# Per-asset window placeholders

`tools/window_slots.json` contains hand-reviewed source-pixel rectangles for all
37 building sprites: 595 visible windows, of which 226 are large enough to hold
a person. Empty lists are intentional for windowless assets.

Each slot stores a stable `id`, `x`, `y`, `w`, `h`, `shear`, and `occupiable`. The coordinates
are the axis-aligned bounds of the actual window in the trimmed source PNG.
`tools/prep_assets.py` copies them into `js/assets-manifest.js`; do not hand-edit
the generated manifest.

At runtime, `js/windows.js` owns source-slot conversion, shared screen positions,
and occupant fitting. The placeholder center is the source rectangle center. The drawn
rectangle's vertical size subtracts `abs(shear) * width` before applying the
canvas shear, so the resulting parallelogram has the source artwork's original
axis-aligned bounds instead of becoming taller than the real window.

Only `occupiable` slots with enough rendered vertical space can spawn a person.
Occupants are additionally constrained to the placeholder's width and height.
Small panes remain valid battle targets and can flicker orange as the building
takes damage, but never spawn occupants. Climb-eating and punch-smashing use the
same per-slot centers as rendering.

Verification covers source bounds, manifest/runtime transform parity, positive
placeholder dimensions, occupancy gates, live damage/fire, natural climbing and
jump-off, and the standing collapse/rubble regression.
