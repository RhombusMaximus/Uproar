## (a) CRITIC — three likely five-minute quitters

**1. A destruction sandbox without a reason to finish a block.**  
You listed verbs and infrastructure, not an arcade contract. If smashing the tenth shop means the same thing as smashing the first, players have seen the game in 90 seconds.  
**Cheapest fix:** One **90-second city block**: destroy a marked quota, then choose **leave with your score or stay for a destruction bonus while police pressure rises**. Clear results screen, personal best, instant retry. No campaign.

**2. Destruction risks feeling like maintenance work.**  
Manual climbing plus repeated window interactions can become “clean every square on this facade.” More animations won’t fix repetitive decisions.  
**Cheapest fix:** A visible **three-hit structural weak point** that collapses the remaining facade, drops nearby climbers, and crushes cars beneath it. Pair the final hit with brief hit-stop, a bass crunch, and a controlled debris burst. Make positioning produce jackpots—not just holding punch.

**3. GROM may be articulated without being alive.**  
Thirteen bones are implementation. Players notice anticipation, appetite, pain, and intent. Constant neutral posing between actions makes him a forklift with teeth.  
**Cheapest fix:** Four event-driven reactions: **eye the next snack, savor a bite, recoil from a shot, celebrate a collapse**. Use head/torso/tail overlays where possible; actions must interrupt them immediately. Expressiveness cannot become input lag.

## (b) OUT-OF-THE-BOX — ranked by fun-per-effort

*Each is a one-weekend slice. Generate and bake assets offline; no runtime AI dependency.*

### 1. GROM holds petty grudges
The last cruiser to hurt him becomes his **personal enemy**: head tracks it, torso bristles, tail snaps. Destroying it triggers one disproportionately smug flourish.

**Pipeline trick:** Remotely author a small reaction family in Skeletor, then reuse it with runtime head-target offsets. One animation set produces apparently contextual acting.  
**Scope:** One remembered attacker, three poses. **Never auto-steer the player.**

### 2. Buildings are secretly cartoon characters
A shop **winces when punched**. Its awning droops like a lip; upper windows narrow; the whole facade takes a terrified breath before collapse.

**Pipeline trick:** Put a building—not a monster—through the skeletal pipeline. Split one existing facade into a handful of rigid parts; generate only cracks and expression overlays.  
**Compounds:** The same flinch rig serves multiple shops, and exaggerated “fear” doubles as readable collapse warning.  
**Scope:** One building type. Keep the footprint and collisions fixed.

### 3. Snacks change GROM’s acting, not his stats spreadsheet
Three readable window occupants: **ordinary snack, spicy chef, marching-band musician**. Respectively: satisfied gulp, smoke-belch that scorches a nearby target, involuntary honk that startles pedestrians.

**Pipeline trick:** One generated occupant atlas + one shared eat animation + three short skeletal endings and procedural sounds.  
**Compounds:** Existing windows become tactical choices; existing fleeing AI becomes the punchline.  
**Scope:** Three snacks, no inventory, no crafting.

### 4. Let the monster audition ridiculous weapons
GROM grabs a streetlamp and discovers it is a **back-scratcher first, club second**. A car gets shaken to hear what rattles before being thrown.

**Pipeline trick:** Author one held-object rig/socket and one reusable “inspect → misuse → attack” sequence. Swap generated props into that choreography rather than making bespoke monster sheets.  
**Compounds:** Future props inherit animation and attachment infrastructure.  
**Scope:** Streetlamp only initially; its attack is the existing punch with longer reach. The joke is cancellable.

### 5. Wear the run on his body
By the end of a block, GROM has **soot on his muzzle, a bent shop sign around his neck, and an emergency light stuck to his tail**. Recent actions leave visual evidence.

**Pipeline trick:** Generate tiny transparent accessories and attach them to existing bones. Bake a couple of reactions to receiving them; don’t redraw the monster.  
**Compounds:** Every run yields a different-looking protagonist and a stronger results-screen image.  
**Scope:** Three attachments, fixed slots, automatic expiry. No cosmetic menu.

## (c) WILDCARD — GROM eats the level

After an exceptional clear, GROM grabs the **entire isometric city as a cardboard diorama**, shakes the remaining cars out like crumbs, and takes a bite from the corner.

**Build the lie:** Cache the city layer to an offscreen canvas, hide the live world, attach that image to his hands, rotate/shrink it, spawn a few falling car sprites, then mask out a bite. One three-second skeletal victory sequence; no actual city-scale physics.

Keep GROM and the HUD outside the cached image. His score pops when he swallows.

**Why I’d bet on it:** “Monster destroys city” is familiar. **“Monster discovers the city is edible packaging”** is a clip people send to someone else.
