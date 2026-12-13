## Recommendation: generate **8–12 civilian masters**, assemble **40–60 rigged variants**

**Ranked approach:**
1. **Fixed-rig modular sprites:** shared pivots, interchangeable body parts, palette swaps, accessories. Best production bet.
2. **SDXL-generated masters → fit/cut into those modules.** Use generation for design, not rig correctness.
3. **Generate and auto-rig 60 independent full-body images.** Avoid initially: anatomy cleanup and hidden-part reconstruction will dominate.

**Core constraint:** prompting cannot guarantee bone alignment. Your **canonical part layout**, not SDXL, must enforce the rig.

---

## (a) Variety engine

### Separate structural variety from cheap cosmetic variety

| Axis | Examples | Implementation |
|---|---|---|
| Silhouette | slim, average, broad, stocky | 3–4 modular body sets; fixed joint locations |
| Outfit | office, tracksuit, hoodie, workwear, summer | Generated/painted torso and leg modules |
| Palette | muted teal, rust, mustard, navy | Semantic palette remapping |
| Head | hair shape, hair color, skin tone | Swappable head/hair modules |
| Accessory | cap, backpack, shoulder bag, glasses | Bone-attached overlays |
| Details | vest, stripes, sleeves, belt | Local edits/overlays |

**Important:** “stocky” means wider contours around the same skeleton initially—not randomly shorter limbs. Height variation should be a separate, tested runtime feature.

For 48 civilians, start with **8 authored outfit/body masters × 3 palettes × 2 head/accessory packages**. Assign combinations deliberately so every pair differs on at least two visible axes. At ~102px, silhouette and large color blocks matter more than prompt-described details.

### Generation strategy

- Lock checkpoint, sampler, steps, CFG, resolution, background, viewpoint and style suffix.
- Keep pixel-art-xl at **0.7** initially. Varying LoRA strength creates style drift, not useful population diversity.
- Generate **3–4 seeds per master brief**; retain one.
- Use identical seed sets across early prompt tests for easier comparison. A seed does **not** lock anatomy.
- Skip regional prompting initially: extra setup, no guarantee of correct limbs or pivots. Use masked edits later for specific repairs.

**Prompt template:**
```text
single adult civilian, full body, [EXACT GAME VIEW],
neutral expression, [CANONICAL BIND POSE],
arms separated from torso, legs separated,
both hands and both feet fully visible,
centered character, consistent character scale, clear margin on all sides,
[BUILD], wearing [OUTFIT], [LARGE COLOR BLOCKS],
chunky retro arcade pixel sprite, bold readable silhouette,
limited palette, consistent dark outline, simple shading,
flat [KEY COLOR] background, no ground shadow
```

**Negative:**
```text
cropped, close-up, perspective foreshortening, action pose,
crossed arms, overlapping limbs, hands in pockets,
multiple characters, extra limbs, missing hands, missing feet,
text, scenery, floor, cast shadow, tiny intricate details
```

Use a key color absent from that outfit. Don’t request transparency and assume SDXL will provide it.

---

## (b) Rig compatibility: enforce it after generation

### 1. Export Tony’s actual rig contract first

Via Skeletor JSON readback, capture:

- Bone names, hierarchy, bind transforms and coordinate conventions.
- Attachment pivots, sprite-local offsets and draw order.
- Existing animation assumptions.
- Native sprite scale and foot baseline.

**Match Tony’s viewpoint and bind pose.** Don’t introduce a T-pose simply because it sounds rig-friendly. A relaxed A-ish pose can improve limb separation, but only if you explicitly map it into the existing bind transforms.

### 2. Define one canonical attachment template

For example, subject to your actual rig:

```text
pelvis, torso, head
upper_arm_L/R, forearm_L/R
thigh_L/R, shin_L/R
hands/feet if independently supported
```

Every interchangeable part must have:

- The same pivot convention.
- Defined endpoint locations where applicable.
- Adequate opaque overlap underneath neighboring parts.
- A bounded silhouette envelope.

**Same bone names alone do not make sprites interchangeable.**

### 3. Fit generated designs to the template

Recommended master-preparation flow:

1. Alpha-key → hole-fill → bounding-box normalization.
2. Review shoulder, elbow, wrist, hip, knee and ankle landmarks.
3. Cut into parts.
4. Rotate/scale or warp each part to canonical endpoints.
5. Reconstruct pixels hidden behind neighboring parts.
6. Pad joint overlaps; clean at final native resolution.
7. Save reusable modules and attachment metadata.

SAM may help obtain masks **if your installed integration supports suitable image segmentation**, but it does not supply a humanoid rig, recover hidden pixels, or reliably distinguish touching clothing/body parts.

**Budget one supervised correction pass per master, not per civilian.** That is the realistic way to eliminate 40 hand-rigs with your current inventory.

Your listed models include **no explicit pose-control model**. Prompt-only full-body alignment will be approximate. A compatible SDXL pose ControlNet would be a later upgrade, not an assumed current capability.

### 4. Assemble and validate through JSON

Have Hermes:

1. Clone the canonical rig.
2. Substitute attachment assets and palette/accessory selections.
3. Apply template offsets.
4. Read JSON back and assert hierarchy, bind transforms, pivots and attachment paths.
5. Render sampled frames from walk/run/flee/die.

Readback verifies editor state; **rendered animation checks verify the art**. Look especially for shoulder gaps, knees, bag clipping and missing rear surfaces during death poses.

Reject or repair masters once; all derived variants inherit the fix.

---

## (c) Throughput on the 3050 8GB

**Measure before promising a population count.** At 768px / 24 steps, budget provisionally **~1–4 minutes per image** with SDXL alone and sensible memory settings. Offloading can push it higher; benchmark five warmed-up images.

For a three-hour evening:

- **Theoretical generation capacity:** roughly 45–180 images at that provisional range.
- **Useful starting queue:** 8 masters × 4 candidates = **32 images**.
- **First production evening target:** establish the template and finish **2–4 masters**.
- **After tooling stabilizes:** **8–12 masters → 40–60 assembled variants** is plausible; cleanup, not sampling, is likely the bottleneck.

### Queue layout

```text
manifest
→ SDXL generation, batch_size=1
→ CPU alpha/normalize/thumbnail checks
→ candidate contact sheet + selection
→ segmentation pass, if useful
→ master fitting / repair
→ palette + accessory assembly
→ Skeletor import/readback
→ animation contact sheets
```

Keep SenseNova unloaded. If segmentation needs VRAM, run it in a separate phase rather than alongside SDXL. Cache every stage and record seed, prompt, model/LoRA identifiers and processing version.

---

## (d) Other LoRAs: write them off for this pipeline

**Do not test the listed video/character-swap LoRAs on SDXL merely because their names sound relevant.** LoRAs target specific architectures and modules; they are not interchangeable.

- lightx2v/I2V/video/turbo adapters: not SDXL sprite accelerators.
- Character-swap adapters: not automatically still-image identity tools.
- Qwen-image outpaint adapters: not SDXL outpainting adapters.

Only reconsider an individual file if its metadata/model card explicitly confirms **SDXL compatibility**. Otherwise expect loading errors, unmatched weights, or unusable behavior—not cheap variants.

---

## (e) Cheapest trick: semantic palettes + head/accessory swaps

**My bet: three-layer variation.**

1. **Indexed palette slots:** skin, hair, upper clothing, lower clothing, shoes, outline; retain each material’s shading ramp.
2. **Head/hair swaps:** highly visible for very little artwork.
3. **Bone-attached hats and bags:** change silhouette without changing the rig.

Don’t globally hue-shift: it changes skin, outline and clothing together and often looks like a recolored clone. Recolor named material ramps, and keep accessory rendering orders explicit.

**First milestone:** one canonical civilian master, six palettes, three heads, two accessories—then run every combination through all four animations. Prove the attachment contract before spending GPU hours on the other masters.
