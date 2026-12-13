## 1. Standardize on one generator—not a model zoo
**Highest payoff / lowest disruption**

- **Base:** `stabilityai/stable-diffusion-xl-base-1.0`.
- **Style:** your **already-proven pixel-art-xl LoRA**, pinned to its exact file/hash. Start at **0.7 strength**, then lock the approved value.
- **Sampler:** DPM++ 2M Karras, **24 steps**, **CFG 5.5**.
- **Canvas:** **768×768**, batch **1**, one isolated subject. Test **1024×1024** only if 768 produces poor anatomy or framing; SDXL generally understands that resolution better.
- **Memory:** FP16 weights, ComfyUI low-VRAM/offload mode, tiled VAE decode if necessary. Close GPU-heavy desktop apps. No refiner, hires-fix, or GPU upscaler.

**Fits with offloading—not a promise of entirely VRAM-resident operation.** First repair ComfyUI and run ten consecutive jobs before adding conditioning models.

**Do not standardize on:**
- **SenseNova 8B:** not a sprite diffusion replacement. FP16 weights alone are roughly **16GB**; quantized variants still compete for scarce VRAM. Keep it unloaded during generation.
- **FLUX-class large models, video diffusion, stacked SDXL ControlNets:** wrong operational burden for this machine.
- A new diffusion family just for pedestrians. Reuse the approved style pipeline.

**Crispness contract:** generate large, then reconstruct/downsample onto a fixed sprite grid. For approximately 205px characters, **102px native → 204px nearest-neighbor display** is clean. If the game requires exactly 205px, author on that grid. Avoid arbitrary noninteger scaling.

---

## 2. Animate the approved character—not repeated interpretations of it
**Highest payoff / moderate setup**

**Default pipeline:**
```text
approved directional master
→ cut/repair rig parts
→ bind to existing 13-bone rig
→ animate in Skeletor
→ runtime animation or deterministic frame export
```

Generate **appearance masters**, not walk-cycle frames. Each genuinely different viewing direction gets an approved master and, where necessary, a separate part set. One flat image cannot supply believable unseen anatomy.

**Per direction:**
1. Generate **4 candidates**, one at a time.
2. Hand-select one; repair silhouette, face, palette and markings.
3. Split into rig attachments. Paint hidden overlap under shoulders, hips and neck.
4. Save attachment pivots and bone bindings.
5. Build movement and the four monster reactions with keyframes.

**Do not use chained img2img**—frame 1 → frame 2 → frame 3 accumulates identity drift.

For an occasional pose the rig cannot express:
- Render the intended pose from the approved rig.
- Feed that render into img2img: **20–24 steps, denoise 0.20–0.35, CFG 4.5–5.5**.
- Always restart from that pose’s deterministic render, never a previously generated frame.
- Composite back only the region requiring repair. Reapprove before shipping.

**Optional reference conditioning:** `h94/IP-Adapter`, **`ip-adapter-plus_sdxl_vit-h`**, starting weight **0.5–0.7**. It helps identity; it does **not** enforce bone placement. Its vision encoder and adapter add substantial memory pressure: cache reference embeddings where supported, offload, and benchmark before adopting.

**No ControlNet in v1.** Your 13-bone JSON is not automatically an OpenPose-compatible skeleton. You already possess a better pose source: the rendered rig.

---

## 3. Script everything between artistic decisions
**High payoff / low effort given your existing API**

Use **one serial GPU queue** with explicit stages:

```text
asset manifest
→ generation
→ existing alpha/key/hole/normalization processing
→ quality report + contact sheet
→ human approval
→ rig/import/export
```

**Manifest fields:** asset ID, direction, model/LoRA hashes, workflow version, prompt, seed, sampler settings, native size, palette, anchor points, rig version and approval status.

**Script:**
- Submission, progress polling, bounded retries and output validation.
- Candidate grids and parameter sweeps.
- Palette mapping, normalization, atlas generation and metadata.
- Skeletor pose application plus **JSON readback verification**.
- Deterministic pose renders and regression comparisons.
- Resume by content hash; never regenerate approved assets accidentally.

**Hand-pass:**
- Master selection.
- Directional identity matching.
- Part separation, hidden anatomy, pivots and face cleanup.
- Approval of genuinely new poses.

**OpenRouter:** use an image-capable model only for ambiguous contact-sheet review or structured asset briefs. Not per-frame approval; local tests should handle routine failures.

---

## 4. Add animation-aware gates—not merely clean-alpha gates
**High payoff / moderate effort**

Keep your blob/debris/hole checks. Add:

| Gate | Concrete test |
|---|---|
| Registration | Foot/root anchor displacement; flag **>1 native pixel** when that anchor should be stationary. |
| Silhouette | Compare against the **expected rig render for that pose**, not the previous frame. Start by flagging mask IoU **<0.85**. |
| Palette | Count colors before forced quantization; measure distance to the approved palette. Flag excessive remapping error. |
| Volume | Compare foreground area against the expected pose; initially flag **>10% unexplained difference**. |
| Identity | Track approved markings/eyes in bone-local regions using template/color-mask tests. |
| Temporal flicker | Warp adjacent frames using known bone transforms; measure residual changes outside occlusions and deliberately animated regions. |
| Pixel integrity | Detect partial-alpha fringes, unexpected isolated pixels and inconsistent pixel-grid alignment. |
| Runtime validity | Verify attachment IDs, pivots, bone hierarchy, frame timing and export bounds against Skeletor readback. |

Those numbers are **initial review thresholds**, not universal rejection rules. Calibrate on twenty accepted frames, including squash/stretch and deliberate flinches.

Produce a **2× nearest-neighbor contact sheet, silhouette overlay and looping preview**. Automated checks cannot certify a good expression.

---

## 5. Character LoRA: optional week-two experiment
**Lower payoff until the masters exist**

**Can SDXL LoRA training happen on 8GB within a week of evenings? Yes, conditionally—not comfortably or automatically.**

Use **kohya/sd-scripts**:
- **15–30 cleaned, approved character images**, varied directions/poses; not thirty near-identical generated guesses.
- **512–768px**, batch **1**, rank **8 or 16**.
- Mixed precision, gradient checkpointing, cached latents, memory-efficient attention, **8-bit AdamW**.
- Train **U-Net LoRA only**; freeze text encoders and cache text embeddings where compatible.
- Start with **800–1,500 optimizer steps**, sample every **200**.

Run a **100-step benchmark first**. Measure peak memory and time, including sampling. That
