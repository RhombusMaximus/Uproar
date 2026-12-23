# Sliding-window animation

Astra's architecture review is in `docs/astra-window-pipeline.md`. The first
runtime slice uses in-plane sliding sashes rather than hinged projection.

## Runtime data

`UproarWindows.fromSource` preserves the authored geometry and adds:

- `openable`: explicit `openable` source override, defaulting to occupiable custom
  windows and procedural fallback windows. Fixed small panes stay closed.
- `openAmount`: continuous 0..1 sash travel.
- `targetOpen`: requested endpoint, independent of occupancy, damage and fire.
- `id`: stable stored source identity used for occupant choice, fire selection,
  reference fixtures and reorder-safe behavior.

`setWindowOpen` rejects fixed panes. `advanceWindow` runs on simulation time,
never render time: opening takes 18 ticks and closing 24 ticks at 60 Hz.
Reversals start from the current amount without snapping. `updateWindows`
advances every building, including offscreen windows.

## Rendering

Each aperture keeps its measured shear, center and bounds. Drawing order is:

1. Opaque interior recess, covering the closed glass baked into the source art.
2. Clipped occupant, when present.
3. Fixed upper glass and moving lower sash/reflection.
4. Independent fire tint.
5. Fixed outer frame, restored after the clip is released.

The sash translates upward by half the aperture height at full openness. Its
size and the outer frame remain constant. Occupant fitting uses a relative inset
so tiny panes cannot overflow their edges.

## Current trigger and verification

While climbing, occupied openable windows within 50 screen-height units request
open; leaving the facade requests close. Consumed occupants never satisfy the
open trigger. Fixed panes and damage-only windows do not spawn people.

`tools/test_windows.js` covers geometry, occupant containment, open/close timing,
mid-travel reversal and fixed-pane rejection. `tools/test_window_mutations.js`
proves the targeted QA reference catches the Sunset Tides flip, brown-family
six-pixel drift, exact and opposite-shear duplicates, and removed reference
windows. Browser verification drives a natural climb and holds outside the
window-eat range until fully open, then leaves and verifies the same building
returns to zero openness with zero browser errors.

The next QA phase is independent image-backed references for the full corpus;
the current reference file is intentionally only the known-regression fixture
set, not a claim of independent approval for all 607 current slots.
