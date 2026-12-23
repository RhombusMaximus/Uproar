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

Climbing uses the articulated GROM rig (idle/walk/punch/kick bone clips) with a
procedural climb pose layered on the idle clip: alternating overhead arm
reaches phased by `m.animT` (which only advances while actually climbing),
opposing leg pumps, a tail sway and a small whole-body bob. `startClimb` points
the 8-way facing at the building center so the pose reads chest-to-the-wall.
`assets/monsters/grom_back.png` is a loading fallback only.

Reaching the roof lip no longer snaps: `startTopOut` runs a 0.42 s smoothstep
hoist from the facade grip onto `clampRoofPoint`'s roof-plane target, with a
small arc over the lip and a crouch/land pose (legs bend, arms press down)
that eases back to standing. The hand-off matches `roofSurfaceY` exactly, so
there is no vertical pop.

Punching/kicking while climbing craters the facade: `punchFacadeHole` stores a
jagged, seeded hole in facade-local coordinates at the impact point (debris
particles fly, `damageBuilding` still owns all damage accounting, and occupied
windows in reach still get smashed). Holes accumulate per building and are
drawn in the same dark palette as the crack overlay until the building
collapses.

`UproarIso.buildingImageKey` also fixes small buildings rendering a same-index
large-building asset; the renderer and occlusion checks now use the correct
`sbld_`/`bld_` key.

Browser verification covers natural climb, measured roof contact, jump-off,
attacks, collapse and rubble traversal with zero console/page errors.
