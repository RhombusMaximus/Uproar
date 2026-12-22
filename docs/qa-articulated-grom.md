# Live articulated GROM QA

Astra verdict: **PASS** (round 2, 2026-12-14).

Round 1 failed the live integration despite the approved offline part-cut:

- Attack clips sampled the world clock, so their visible phase did not match the
  gameplay attack or damage event.
- The kick animated a bone with no visible part bound to it.
- The renderer anchored the transparent bottom of the source canvas instead of
  the painted soles, leaving GROM visibly suspended above his shadow.

Fixes:

- `startAttack` / `updateAttack` now own local entry, contact, and recovery
  clocks. Damage fires once at the displayed contact phase; active attacks are
  not accidentally interrupted, and simultaneous inputs resolve punch-first.
- Punch contacts on frame 2 of 10. Kick contacts on frame 4 of 16.
- Kick drives the visible `Leg L1` forward with an opposing `Arm L` swing.
- The lowest transformed painted sole anchors the rig to the ground each frame;
  walking no longer adds a whole-body vertical bob.
- V15 binds a visible swinging tail and uses articulated layers during climbing
  and falling. Legacy climb/whole-sprite images are loading fallbacks only.
- Missing clips now emit explicit diagnostics and use the whole-sprite fallback.

Verification:

- 40 real-input attack triggers: ten world-clock offsets for each attack in each
  facing, alternating stationary and immediately-after-walking. Every trigger
  started before contact, reached its contact event, and completed recovery at
  `z=0`. Contact timing stayed within one fixed simulation step.
- Both facings captured at punch and kick contact poses. Astra confirmed the
  silhouettes remain distinct without relying on labels or flashes.
- Original no-teleport/no-restart regression passed: walk, punch, kick, real
  collapse, two-axis movement afterward, destruction accounting stable after
  eight seconds, and zero console/page errors.

V15 follow-up:

- Punch now extends the visible front arm horizontally with a slight shoulder
  turn; kick raises and extends the visible front leg while the arms counter-swing.
- Forty real-input attack triggers again passed across both facings and varied
  world-clock offsets, with contact and recovery intact.
- A natural no-teleport walk → facade climb → jump-off sequence drew all eight
  articulated layers in climb and fall, including the tail, with zero errors.
- The original natural-input collapse and two-axis rubble traversal regression
  also passed, with stable destruction accounting and zero browser errors.

Non-blocking polish: the kick remains compact; a stronger toe-out silhouette
would improve readability. Stationary idle breathing still has a small root
offset, and future evidence captures should use a less obstructed background.
