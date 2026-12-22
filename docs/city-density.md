# Downtown density

The city generator favors tall downtown buildings rather than uniformly mixing
low assets. `UproarIso.weightedBuildingIndex` weights each main building by its
measured wall height (`h - roofFrontY`) with a 1.5-power curve. About 90% of
seeded draws are tall assets, while low buildings remain possible.

Only 5% of lots become parks and 15% may add a corner shop. Road and footprint
placement guards are unchanged.

`node tools/test_city_density.js` checks 4,000 seeded weighted draws. The browser
corpus aggregates 20 generated cities for total density, low-rise fraction and
tall-primary fraction, then captures the live city. The standing gameplay,
window, door, roof and audio regressions remain required.
