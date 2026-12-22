# Astra — window QA and animation pipeline

## Recommendation

**Keep the per-asset geometry, but stop treating it as its own reference.** Your current tests establish that the renderer follows the slot file—not that the slot file follows the artwork. A consistent six-pixel mistake can pass almost everything.

For animation, **use clipped sliding sashes first, not hinged windows**. Sliding is compatible with your existing affine geometry and vanilla Canvas. The major prerequisite is replacing—or masking—the closed windows already painted into the building sprites. Translucent overlays alone cannot make those windows genuinely open.

The attached audits are useful diagnostics, but they are not independent ground truth. I would not certify the 599 slots from those composites.

### Ranked priorities

| Rank | Recommendation | Reason |
|---|---|---|
| **P0** | Capture independent source-image aperture references and negative regions | Catches bad coordinates, facade flips, doors, and signs |
| **P0** | Normalize geometry and introduce stable window IDs | Eliminates order-dependent behavior and incompatible runtime paths |
| **P0** | Add image-backed checks plus deliberate bug mutations | Proves the QA pipeline catches the failures you actually experienced |
| **P1** | Create clean aperture backplates and reusable sash/frame assets | Necessary to remove baked-in closed-window imagery |
| **P1** | Add deterministic openness state, separate from occupant and damage state | Supports reversible animation, combat, and small panes |
| **P2** | Cache static layers and add visual-only LOD | Optimize after correctness; do not let LOD change gameplay |

---

# 1. QA pipeline

## A. Capture references that do not originate from the slot coordinates

Create a separate `window_reference` package, tied to each original PNG by content hash.

For each of the 37 assets, capture:

1. **Decoded PNG dimensions and source hash.**
   - Read the actual file, not the generated manifest.
   - Compare decoded dimensions against the manifest.
   - An image change invalidates its reference approval.

2. **Facade polygons and local slope evidence.**
   - Annotate facade boundaries from rooflines, ledges, or masonry edges.
   - Record expected screen-space slope/sign per facade.
   - Give recessed or center-spine faces their own identity.
   - Do **not** infer facade from the sign of the window’s horizontal offset.

3. **Independent aperture outlines.**
   - Mark the actual window opening, excluding surrounding wall and decorative trim.
   - Use four corners for ordinary parallelograms; masks/polygons for obstructed or unusual openings.
   - Record whether a reference describes an individual pane or a complete window assembly.
   - Annotate on the original image **with slot overlays hidden**.

4. **Semantic negatives.**
   - Door, glass door, sign, vent, wall panel, and other easily confused regions.
   - Storefront glass needs an explicit classification: fixed glazing, openable window, or door—not simply “large rectangle.”

5. **Visual archetypes.**
   - Reference patches for representative window/frame types.
   - Include examples from both facade orientations.
   - Capture the full opening with context, not a crop generated from the candidate coordinates.

This is a bounded, one-time annotation investment. Image matching can propose outlines, but someone must independently approve ambiguous classifications. A template matcher cannot reliably decide whether a glass rectangle is a door.

**Avoid circular validation:** the reference authoring tool must not initialize its outlines from `window_slots.json`. Generated overlays and screenshots belong in the test output, not in the reference-input directory.

## B. Validate source geometry before rendering

First freeze the meaning of the existing fields:

> `x/y/w/h` describe the axis-aligned bounds of a centered, vertically sheared aperture.

Under that convention, let:

```text
cx = x + w/2
cy = y + h/2
H  = h − abs(shear) × w
```

The source-space corners are:

```text
(cx + u, cy + shear × u + v)
u ∈ {−w/2, +w/2}
v ∈ {−H/2, +H/2}
```

That is consistent with Canvas’s `transform(1, shear, 0, 1, ...)`.

**Reject invalid `H`; do not silently clamp it.** The current `Math.max(2, ...)` can make the rendered aperture taller than its authored bounding box and conceal bad data.

Run:

- Finite-value, positive-size, image-boundary, and supported-shear checks.
- Unique stable IDs.
- Polygon overlap checks, **regardless of shear sign**.
- One-to-one matching between runtime slots and independently marked openings.
- Explicit handling of intentional multi-pane assemblies.
- Slot-to-negative-region intersection checks.

One-to-one matching matters: two slots can both align well with the same real window. Independent per-slot scores would accept both.

## C. Quantitative image-backed tests

Use geometry references as the primary oracle; image/template scores provide supporting evidence and diagnose corrections.

| Failure | Test | Diagnostic output |
|---|---|---|
| Facade flip | Compare ordered aperture corners and top/bottom edge slopes with reference; test both shear signs against local image edges | Current versus alternative-sign score |
| Systematic offset | Match each slot to its reference; calculate center residuals per asset and facade | Median `Δx/Δy`, residual spread, affected IDs |
| Duplicate | Polygon intersection plus one-to-one reference assignment | Both slot IDs and contested reference |
| Door/sign classification | Semantic reference match and negative-mask intersection | Wrong class and offending pixels |
| Wrong size | Corner distances, boundary distance, and aperture coverage | Missing/excess aperture regions |
| Missing window | Unmatched independently identified opening | Reference ID with no slot |
| Wrong anchor/scale | Browser-rendered geometry compared with independent expected source-to-screen landmarks | Pixel residuals at multiple scales |

### Template/edge comparison

For each reference opening:

- Search a bounded source-space neighborhood, initially **±10 pixels**, covering the known six-pixel error.
- Score perimeter alignment using **oriented edge distance**, not just RGB similarity.
- Use facade-slope edges separately from vertical jambs and interior reflections.
- Compare both shear signs.
- Compare the current placement against the best alternative.

Report the best suggested translation; **do not apply it before evaluating the candidate**. Otherwise the test registers away the bug.

Repeated office windows are a trap: a matcher can jump to the neighboring identical pane. Constrain searches by facade, reference identity, row ordering, and one-to-one assignment. Low confidence or ambiguous matches must block approval rather than become silent passes.

### Detect collective drift

For matched slots, compute:

```text
residual = candidate center − independent reference center
```

Aggregate by facade, asset, and related asset family. Report both the median vector and dispersion.

A cluster near `(6, 0)` with low dispersion is a systematic placement defect, not 33 unrelated exceptions. Row/column consistency alone will not detect it: an entire grid can be consistently wrong.

## D. Practical acceptance gate

Use these as **initial source-pixel tolerances**, then calibrate once against independently approved examples. Do not loosen them automatically to make the corpus pass.

| Gate | Initial requirement |
|---|---|
| Integrity | Every PNG/hash/dimension matches its approved reference |
| Coverage | Every intended aperture matched exactly once; no unexplained extra slots |
| Semantics | Zero unapproved door/sign/vent assignments |
| Orientation | Zero facade-sign mismatches |
| Position | Matched center error ≤1 source pixel |
| Shape | Mean boundary distance ≤1 source pixel; maximum corresponding-corner error ≤1.5 pixels |
| Collective bias | Block a group of ≥3 slots if ≥80% have a same-direction residual exceeding 1 pixel |
| Duplicates | Zero unexplained shared-reference assignments; flag intersection/minimum-area >0.75 regardless of shear |
| Reference confidence | No unresolved ambiguous matches |
| Runtime | Browser render, hit-testing, occupancy, and animation tests pass |
| Regression sensitivity | Required injected defects are detected |

Do not impose one universal IoU cutoff on everything. A one-pixel boundary error can devastate IoU on a tiny pane. Use boundary/corner distances as primary metrics; add area coverage for larger openings.

Exceptions must be per-reference, explained, and versioned—not “ignore this asset.”

**599 slots over 37 assets is an inventory check, not a correctness requirement.** Legitimate removals or subdivisions should change the count through an explicit reviewed diff.

## E. Prove the checker works

Add mutation tests that deliberately:

- Flip each SUNSET TIDES center-window shear.
- Shift all 33 affected brown-brick slots right by six source pixels.
- Shift one isolated slot.
- Insert an exact duplicate.
- Insert a near-duplicate with the opposite shear.
- Move a slot onto a labeled door or sign.
- Remove a slot.
- Change manifest dimensions without changing the PNG.
- Reorder the slot list.

The first eight must fail the relevant gate. Reordering must leave rendering, occupant selection, fire selection, and saved-state identity unchanged.

Keep the existing formula tests as unit tests. Rename them accordingly: **“geometry conversion consistency,” not “asset alignment verified.”**

---

# 2. Animation pipeline

## A. Add data without disturbing the approved geometry

Keep authored geometry immutable. Add explicit semantics and presentation data:

```js
{
  id: "pinkhotel.center.upper",
  facadeId: "center-recess",
  x, y, w, h, shear,

  kind: "window", // window | fixedGlass | ...
  capabilities: {
    occupiable: true,
    openable: true,
    damageable: true
  },

  visual: {
    styleId: "hotel-slide",
    apertureMaskId: "...",
    backplateId: "...",
    frameId: "...",
    sashId: "..."
  },

  motion: {
    type: "slideUp", // slideUp | slideSide | fixed
    travelFraction: 0.5,
    openMs: 300,
    closeMs: 400
  }
}
```

Style records should carry reusable sash partitioning, pane count, frame width, colors, reflections, and authored travel limits. Use per-window overrides only where the source artwork requires them.

Keep these distinct:

- **Semantic opening:** what the original artwork depicts.
- **Combat target:** existing exact per-window target geometry.
- **Visible aperture mask:** where animation may replace pixels.
- **Free opening:** the portion not covered by the moving sash.

They may coincide, but do not assume they do.

Small panes can have `occupiable:false` and `openable:true`. Fixed glazing should be `openable:false`, not given an implausible sash animation just for uniformity.

## B. Remove the baked-in closed window

This is the biggest rendering dependency.

Today, a translucent fill leaves the original glass, reflections, and mullions visible beneath it. Moving a new sash over that produces **two windows**, not an opening.

For the first implementation:

1. Draw the original building.
2. Inside the approved aperture mask, draw an **opaque clean recess/backplate** covering baked-in movable imagery.
3. Draw interior contents.
4. Draw the fixed glazing and moving sash.
5. Restore the fixed frame, sill, and relevant foreground occluders.

An authored clean-building variant is also valid, but per-style/per-aperture backplates are a smaller initial migration.

Do not copy a rectangular source crop and translate it directly: it includes the old background and possibly frame pixels. Extract or author masked sash/glass layers. If extracting from the PNG, rectify into local facade coordinates once during asset preparation, then apply the runtime shear once.

For the initial release, prefer **in-plane sliding**. Hinged/casement motion requires extra projected geometry, more occlusion rules, and probably additional art.

## C. One local-to-screen transform

Normalize every runtime window into the same geometry representation. Store local dimensions in source pixels and apply the building scale once:

```text
screenX = anchorX + scale × (cx − imageWidth/2 + u)
screenY = anchorY + scale × (cy − imageHeight + shear×u + v)
```

Use that transform for:

- Rendering.
- Debug geometry.
- Combat centers and polygons.
- Effects.
- Pointer/hit-test inversion.

This preserves existing centers while eliminating scattered scale assumptions.

Draw in this order:

1. Opaque recess/backplate.
2. Interior shadow.
3. Occupant, if eligible.
4. Fixed pane.
5. Translated moving pane, glass tint, and reflection.
6. Fixed frame and sill.
7. Cracks and appropriate fire effects.

Clip interior content to the aperture. Clip sash travel to its authored track/opening. Draw the fixed frame afterward so clipping does not cut off its exterior trim.

An occupant behind glass can remain visible, but a leaning or reachable occupant should depend on the **actual free-opening region**, not merely `openAmount > 0`.

## D. Deterministic state and timing

Separate three concerns:

```js
{
  openAmount: 0,          // 0..1
  targetOpen: 0,          // 0 or 1
  integrity: "intact",    // intact | cracked | shattered
  occupant: "absent",     // absent | inside | leaning | consumed
  holdUntilTick: 0
}
```

Derive `closed/opening/open/closing` from openness and target rather than storing contradictory booleans.

Use the simulation’s fixed tick, for example 60 Hz:

- Full opening travel: **18 ticks / 300 ms**.
- Full closing travel: **24 ticks / 400 ms**.
- Optional seeded open hold: **120–300 ticks**.
- Reverse from the current amount; never reset to an endpoint.
- A half-open reversal takes half the full closing duration.
- Rendering must not advance state.

Linear openness is sufficient initially. If easing is added, apply it consistently to sash position and exposed-opening calculations.

### Trigger policy

| Trigger | Behavior |
|---|---|
| Occupant reveal/taunt | Request open; permit leaning only when clearance is adequate |
| Nearby monster | Seeded reaction policy with cooldown/hysteresis; no per-frame random rolls |
| Interaction | Open if permitted; otherwise require the defined break action |
| Punch/damage | Update that pane’s integrity; shattered glazing remains shattered |
| Fire | Independent effect; does not spawn an occupant or imply openability |
| Occupant consumed | Remove occupant; optionally request close after a delay |
| Building death | Cancel interactions/timers and apply one explicit disappearance/collapse policy |

A shattered pane is not necessarily an open sash. Keep those states orthogonal.

Use stable IDs and a seeded per-window random stream. Do not seed by array index or consume a shared random stream during drawing.

---

# 3. Current architecture problems to fix

1. **Empty authored lists fall through to procedural windows.**  
   `info.windows && info.windows.length` cannot distinguish “reviewed: no windows” from “missing data.” Use an explicit coverage status. An approved empty list must produce zero slots.

2. **There are incompatible runtime window shapes.**  
   The procedural fallback lacks `w/h`, yet `occupantBox()` reads them. That path can produce `NaN`. Normalize both paths before rendering.

3. **The grid generator does not store `cols`.**  
   `screenPos()` defaults to four even when generation chose two or three.

4. **Occupancy depends on world-render scale.**  
   `h >= 8` makes the same authored pane spawn people or not depending on footprint fitting. Decide whether that is intentional. Prefer stable gameplay eligibility and a separate visual LOD rule.

5. **Occupant sizing has inconsistent units.**  
   Authored `w/h` are already scaled, but the art-slot call uses `sc = 1` for base height and sill inset. Normalize units and test at several scales.

6. **The occupant-fit test does not test containment.**  
   Width/height being smaller is insufficient; the vertical offset can still cross the aperture. Assert all box edges, then enforce clipping.

7. **IDs are currently array positions.**  
   Removing a duplicate changes pedestrian choice and `wi % 3` fire selection for subsequent slots. Stable IDs must drive those choices and regression fixtures.

8. **Shared centers are necessary, not sufficient.**  
   A wrong shear preserves the center. Combat tests need polygons and, where relevant, the moving free-opening region.

9. **`img.width` is accessed before the missing-image guard.**  
   Validate loading and nonzero dimensions before calculating `fitW`.

10. **Animation cannot remain a draw-loop concern.**  
    Offscreen windows must advance on simulation time. Culling must not freeze timers or affect replay outcomes.

---

# 4. Minimal implementation sequence

### Phase 1 — Geometry and identity

- Introduce stable asset/window IDs.
- Decode and verify PNG metadata.
- Formalize the AABB/shear contract; reject invalid dimensions.
- Normalize runtime geometry and fix empty-list fallback.
- Add polygon generation and inverse transforms.
- Retain current behavior behind compatibility tests.

### Phase 2 — Independent QA

- Build references first for SUNSET TIDES, brown-brick families, and duplicate-prone offices.
- Implement one-to-one matching, negative-region checks, residual reports, and mutation tests.
- Extend references to all 37 assets.
- Emit machine-readable results plus failure-only crops showing candidate, reference, and residual vector.

### Phase 3 — Animation vertical slice

Implement three fixtures:

- One occupied sliding window.
- One small unoccupied openable pane.
- One fixed damage-only pane.

Build the opaque backplate, sash, frame, clipping, fixed-tick state, and interaction policy. Do not roll out translucent approximations across the corpus first.

### Phase 4 — Corpus rollout and optimization

- Assign approved styles.
- Add exceptional masks/occluders.
- Cache immutable layers in ordinary offscreen canvases.
- Benchmark the heaviest representative scene; set a measured window-render budget.
- Keep QA tooling outside the runtime bundle.

---

# 5. Acceptance tests

### Geometry and integration

- Every slot passes independent source-space alignment checks.
- Camera movement translates sprites and windows identically.
- Minimum, typical, maximum, and noninteger production scales preserve alignment.
- DPR 1 and 2 do not alter logical geometry.
- Rendered aperture corners and combat polygons agree.
- Reordering records changes neither behavior nor appearance.
- Approved zero-window assets never generate fallback slots.

### Animation

- Capture `openAmount = 0, .25, .5, .75, 1` for both shear signs.
- Aperture center, outer bounds, and fixed frame remain unchanged through motion.
- Sash dimensions remain constant during translation.
- No closed-glass ghost remains in the exposed opening.
- No interior/occupant pixels escape the approved mask, allowing only defined antialiasing tolerance.
- Closed→open→closed returns to the original closed render when damage, lighting, and occupant state are held constant.
- Mid-animation reversal is position-continuous.
- Different render frame rates produce identical simulation state at the same tick.
- Offscreen intervals do not change outcomes.
- Fixed panes reject open commands.
- Small damage-only panes never spawn or draw people.
- Shattering during opening or closing cannot regenerate intact glass.
- Consumed occupants never reappear through later animation.
- Building death cancels window interactions predictably.

Use a pinned browser for strict visual baselines; use geometric and mask-based assertions across browsers rather than demanding identical antialiasing everywhere.

**Release gate:** no unresolved geometry or semantic failures, all known-bug mutations caught, deterministic animation tests passing, and failure-only review signed off. User review should validate presentation—not discover another uniformly shifted facade.
