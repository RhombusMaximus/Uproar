# Gameplay polish and release QA session

Base: `550a9d8`. Changes were independently reviewed and rerun before release.

- `js/floaters.js` coalesces nearby matching events into multipliers, stacks
  distinct labels using measured text widths, and caps informational spam before
  damage/rewards. Layout is pure and does not mutate simulation positions.
- Articulated idle uses the painted-sole anchor without root oscillation; no
  approved art or attack clips changed.
- The full controls panel yields to a compact help hint after 12 seconds.
- City victory is evaluated before quota advancement when one collapse meets
  both goals; ordinary quota advancement still works.

Verification included all Node suites, the 40-trigger attack matrix, zero idle
sole movement over 216 samples, a collision-free capped collapse burst, and a
13-check natural-input release session covering car throw, real collapse,
rubble traversal, roof attack/exit, police damage, loss/restart and assisted-win
setup. HTTP and file-mode smoke tests passed with zero errors.

Known limits: the win threshold used production collapse methods with debug
setup rather than an attack-only 60% run; non-Chrome browsers and repeated
same-corner roof-hop behavior remain outside this release's verified scope.
