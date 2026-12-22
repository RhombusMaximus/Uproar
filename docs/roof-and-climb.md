# Roof contact and climbing orientation

`tools/roof_fronts.json` stores the measured source-PNG Y coordinate of each
building's front roof/facade corner for all 37 assets. Runtime wall height is:

```text
roofH = (image.height - roofFrontY) * buildingScale
```

Using full image height incorrectly included roof depth and made GROM hover over
the walkable plane. `tools/test_roofs.js` verifies every landmark and conversion.

`UproarIso.clampRoofPoint` centers roof entry on small footprints so GROM's body
does not start half-off the roof. Normal roof movement can still walk off edges.
`UproarIso.roofSurfaceY` then interpolates between the rear and front roof
landmarks using the footprint's normalized depth, rather than subtracting the
same wall height from every ground-plane Y coordinate.

Climbing uses `assets/monsters/grom_back.png`, a purpose-generated matching back
view with GROM's chest toward the wall. It is despeckled by `tools/prep_assets.py`
from `assets-src/pixellab/grom/back.png`; ground, roof and falling retain the
articulated rig. The back pose has a small simulation-driven rocking motion.

`UproarIso.buildingImageKey` also fixes small buildings rendering a same-index
large-building asset; the renderer and occlusion checks now use the correct
`sbld_`/`bld_` key.

Browser verification covers natural climb, measured roof contact, jump-off,
attacks, collapse and rubble traversal with zero console/page errors.
