// UPROAR — isometric monster-crushes-city MVP. Plain canvas, no frameworks.
/* global window, ASSET_MANIFEST, AssetLib */
(function () {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const overlay = document.getElementById('overlay');
  const overlayText = document.getElementById('overlayText');
  const goText = document.getElementById('goText');
  let rigVisible = false;
  const GMROM_CLIPS = {};
  // articulated limb composite during climb/topout (toggle for A/B testing)
  let GROM_CLIMB_BONES = true;
  const GROM_PARTS = [
    { name: 'backing', bone: null, pivot: null },
    { name: 'tail', bone: 'Tail 1', pivot: [214, 224] },
    { name: 'leg_back', bone: 'Leg R1', pivot: [238, 230] },
    { name: 'arm_back', bone: 'Arm R', pivot: [235, 165] },
    { name: 'torso', bone: 'Root', pivot: [175, 170] },
    { name: 'leg_front', bone: 'Leg L1', pivot: [160, 238] },
    { name: 'arm_front', bone: 'Arm L', pivot: [130, 165] },
    { name: 'head_jaw', bone: 'Neck', pivot: [160, 120] },
  ];

  // ---------- constants (asset-derived, see tools/prep_assets.py) ----------
  // TILE_W / TILE_H / HALF_W / HALF_H / DIRS / isoX / isoY / screenToIso /
  // worldStep / dirFromVec / screenDirToWorld live in js/iso.js (loaded
  // before this script). We destructure them once at the top so the rest
  // of game.js reads as it always did.
  const iso = window.UproarIso;
  const TILE_W = iso.TILE_W, TILE_H = iso.TILE_H;
  const HALF_W = iso.HALF_W, HALF_H = iso.HALF_H;
  const DIRS = iso.DIRS;
  const isoX = iso.isoX, isoY = iso.isoY;
  const screenToIso = iso.screenToIso, worldStep = iso.worldStep;
  const dirFromVec = iso.dirFromVec;
  const GRID_W = 20, GRID_H = 14;
  const PED_SCALE = 0.55;                   // door-scale humans; variant height is 18px
  const WINDOW_PED_HEIGHT = 8;              // occupants fit wholly inside tiny windows
  const CAR_SCALE = 0.45;                   // car frames are 100..128 px
  const BLD_SCALE = 0.7;                    // 1.4x the old 0.5 — buildings dwarf GROM
  const SMALL_BLD_SCALE = 0.62;             // low-rise corner shops (256-cell art)
  const CLIMB_TIME = 0.8;                   // seconds to climb a facade

  // file:// vs http(s): fetch() is blocked by Chrome's CORS on file:// (the page
  // origin is null), and the requests still surface as console errors. Skipping
  // them entirely keeps the file:// build clean — the rig/clip code has whole-
  // sprite fallbacks (anim_*.png, gator.png) and AssetLib loads images via <img>
  // tags which work fine on file://.
  const IS_FILE = location.protocol === 'file:';
  function safeFetch(url, onText, onError) {
    if (IS_FILE) return;
    return fetch(url).then(r => {
      if (!r.ok) throw new Error(url + ': HTTP ' + r.status);
      return r.text();
    }).then(onText).catch(onError || (() => {}));
  }

  const M = window.ASSET_MANIFEST;
  // voxel prototype (js/voxel.js): index of brownold_master_1 in the big
  // building list — the first placed big building is forced to this asset.
  const VOX_IDX = (M.buildings || []).findIndex(x => /brownold_master_1/.test(x.file));
  let voxForceOnce = false;

  // ---------- state ----------
  const state = {
    mode: 'title',            // title | play | paused | cleared | over | won
    score: 0,
    health: 100,
    buildingsTotal: 0,
    shake: 0,
    time: 0,
    blockT: 90,
    block: 1,
    quota: 8,           // buildings to level this block
    pressure: 0,
    banked: 0,
    best: Number(localStorage.getItem('urBest') || 0)
  };
  const keys = {};
  let tiles = [];             // {kind:'road'|'block', img}
  let buildings = [];
  let props = [];
  let cars = [];
  let peds = [];
  let particles = [];
  let floaters = [];          // score popups {x,y,txt,life,color}
  let monster = null;
  let police = null;
  let cam = { x: 0, y: 0 };
  let helpVisible = true;
  let assetsReady = false;
  let PED_VARIANTS = [];
  let WINDOW_PEDS = [];
  let rigLoadedCiv = false, walkClipRaw = null, riggedPed = null;

  // ---------- iso helpers (isoX/isoY/screenToIso/worldStep/dirFromVec from js/iso.js) ----------
  // (Constants/functions are destructured from window.UproarIso at the top of this IIFE.)


  // ---------- world generation ----------
  const CIVILIAN_CARS = ['PixelWheels_Ferrari_Red', 'PixelWheels_Ferrari_Yellow', 'PixelWheels_Ferrari_Green',
    'PixelWheels_Dodge_Red', 'PixelWheels_Dodge_Blue', 'PixelWheels_Porsche_Red', 'PixelWheels_Taxi',
    'PixelWheels_Ambulance', 'PixelWheels_OldVan', 'PixelWheels_IceCreamVan', 'PixelWheels_PickUp'];

  function isRoad(i, j) { return (i % 4 === 3) || (j % 4 === 3); }

  // ---------- ambient traffic constants ----------
  const TRAFFIC_TARGET = 9;        // driving cars maintained on the road grid
  const TRAFFIC_HARD_CAP = 12;     // never let driving cars exceed this
  const TRAFFIC_GARAGE_CAP = 40;   // total cars[] ceiling (parked + traffic + wrecks)
  const TRAFFIC_SPEED = 1.7;        // cruising speed, tiles/s
  const TRAFFIC_FLEE_SPEED = 3.4;   // when GROM is near
  let trafficSpawnCd = 0;           // seconds until the next edge spawn attempt

  function genWorld() {
    tiles = [];
    // voxel prototype: force the FIRST big building of each city to be the
    // brownold_master_1 asset so the ply2d building always exists (the natural
    // weighted pick does not guarantee a placement). Geometric fitting, HP,
    // windows and doors are all computed from that asset exactly as usual.
    voxForceOnce = VOX_IDX >= 0;
    for (let j = 0; j < GRID_H; j++) {
      for (let i = 0; i < GRID_W; i++) {
        let img;
        if (isRoad(i, j)) {
          // The pack bakes BOTH road axes as two families (measured slopes):
          //   asphalt_* lines slope +0.5 -> SE-NW strips (fixed j, varying i)
          //   street_*  lines slope -0.5 -> SW-NE strips (fixed i, varying j)
          //   idx 0-2 plain / 3-4 zebra / 5-6 arrows / 7 patchy manhole
          const intersection = (i % 4 === 3) && (j % 4 === 3);
          const fam = (j % 4 === 3) ? 'asphalt_' : 'street_';
          const nearIsect = intersection || (i % 4 === 2) || (i % 4 === 0) || (j % 4 === 2) || (j % 4 === 0);
          if (intersection) {
            img = AssetLib.images['tile_xwalk_0']; // the cross-hash box IS the intersection
          } else {
            const r = Math.random();
            const idx = nearIsect ? (Math.random() < 0.5 ? 3 : 4)
              : r < 0.62 ? ((Math.random() * 3) | 0)
              : r < 0.92 ? 5 + ((Math.random() * 2) | 0)
              : 7;
            img = AssetLib.images['tile_' + fam + idx];
          }
        } else {
          // weighted ground: wooden boardwalk + dirt/grass are terrain, keep rare
          const r = Math.random();
          if (r < 0.01) img = AssetLib.images['tile_lot_5'];        // boardwalk — rare
          else if (r < 0.05) img = AssetLib.images['tile_lot_6'];   // dirt
          else if (r < 0.13) img = AssetLib.images['tile_lot_7'];   // grass
          // pure families only — path-variant tiles are reserved for entrances
          else img = AssetLib.images[r < 0.56 ? 'tile_lot_0' : 'tile_pave_0'];
        }
        tiles.push({ kind: isRoad(i, j) ? 'road' : 'block', img, i, j });
      }
    }

    // buildings: one per block (blocks are the 3x3 interior between road strips)
    buildings = [];
    const bnames = Object.keys(M.buildings ? M.buildings : []);
    const parkTiles = new Set(), parkOpen = [];
    for (let bi = 0; bi * 4 + 2 < GRID_W; bi++) {
      for (let bj = 0; bj * 4 + 2 < GRID_H; bj++) {
        const bx = bi * 4, by = bj * 4;
        if (Math.random() < 0.05) {
          // Rare park break in an otherwise tall, dense downtown.
          const pond = Math.random() < 0.45 && !!window.AssetLib.images['tile_water_0'];
          for (let pi = bx; pi < bx + 3 && pi < GRID_W; pi++) {
            for (let pj = by; pj < by + 3 && pj < GRID_H; pj++) {
              const t = tiles[pj * GRID_W + pi];
              if (!t || t.kind === 'road') continue;
              const center = pond && pi === bx + 1 && pj === by + 1;
              t.img = window.AssetLib.images[center ? 'tile_water_0' : 'tile_grass_0'];
              t.mirror = false;
              parkTiles.add(pj * GRID_W + pi);
              if (!center) parkOpen.push([pi, pj]);
            }
          }
          continue; // park block
        }
        const b = placeBuilding(bx, by, 2, 2);
        if (b) buildings.push(b);
        // Occasional corner shop, not a low-rise in every other lot.
        if (Math.random() < 0.15) {
          const b2 = placeBuilding(bx + 2, by + 2, 1, 1, [b], true);
          if (b2) buildings.push(b2);
        }
      }
    }
    state.buildingsTotal = buildings.length;

    // voxel prototype (js/voxel.js): render the FIRST brownold_master_1
    // placement from its carved ply2d volume. HTTP only — on file:// the
    // module refuses to load and the normal sprite path is used.
    window.UproarVoxel.init();
    for (const b of buildings) {
      const info = (b.small ? M.smallBuildings : M.buildings)[b.imgIndex];
      if (!b.small && info && /brownold_master_1/.test(info.file)) {
        window.UproarVoxel.tagCandidate(b);
        break;
      }
    }

    // ground under buildings — family-matched (grey brick w/ grey, tan w/ tan):
    //   tan families (beige/pink/motel): lot_0 pure tan pad, lot_1-3 accents
    //   grey families (brick/office/green/glass): pave_0 pad, pave_1-3 accents
    // the accent variants carry the pack's contrasting entrance paths
    const bFamily = (b) => {
      const f = (b.small ? M.smallBuildings[b.imgIndex] : M.buildings[b.imgIndex]).file;
      return /beige|pink|motel/.test(f) ? 'tan' : 'gray';
    };
    const padImg  = (fam) => AssetLib.images['tile_' + (fam === 'tan' ? 'lot_0' : 'pave_0')];
    // accents: tan family = lot_1-3 (gray paths); gray family = pave_1-6
    // (tan paths AND light-gray paths — the pave set has both)
    const accImg  = (fam) => AssetLib.images['tile_' + (fam === 'tan' ? 'lot_' : 'pave_') + (1 + ((Math.random() * (fam === 'tan' ? 3 : 6)) | 0))];
    const setTile = (i, j, img) => {
      if (i < 0 || j < 0 || i >= GRID_W || j >= GRID_H) return;
      if (isRoad(i, j)) return;
      const t = tiles[j * GRID_W + i];
      if (t) t.img = img;
    };
    // primary buildings paint their whole 3x3 lot; corner shops paint their tile
    for (const b of buildings) {
      const fam = bFamily(b), pad = padImg(fam);
      b.family = fam;
      // footprint = pure pad; the block-edge ring gets path/transition tiles
      // (buildings never extend past the path ring)
      for (let i = b.bx; i < b.bx + b.fw; i++) for (let j = b.by; j < b.by + b.fh; j++) setTile(i, j, pad);
      if (b.fw === 2) {
        // the visible block-edge ring (3x3 lot minus footprint) = path tiles;
        // the corner-shop tile (if any) keeps its own pad via insideBuilding
        for (let i = b.bx; i < b.bx + 3; i++) for (let j = b.by; j < b.by + 3; j++) {
          if (i >= b.bx && i < b.bx + b.fw && j >= b.by && j < b.by + b.fh) continue;
          if (insideBuilding(i, j)) continue;
          setTile(i, j, accImg(fam));
        }
      } else {
        // walkway on the two tiles flanking the shop's south vertex
        for (const [wi, wj] of [[b.bx + b.fw - 1, b.by + b.fh], [b.bx + b.fw, b.by + b.fh - 1]]) {
          if (!insideBuilding(wi, wj)) setTile(wi, wj, accImg(fam));
        }
      }
    }

    // park furniture: benches, trash cans, trees on open park grass
    props = [];
    const parkPropNames = ['Bench_Wooden', 'Bench_Concrete', 'Public_Bin_1', 'Tree_1', 'Palm_1', 'Wheelie_Bin_1A'];
    for (const [i, j] of parkOpen) {
      const count = 1 + ((Math.random() * 2) | 0); // 1-2 items per free park tile
      for (let n = 0; n < count; n++) {
        const name = parkPropNames[(Math.random() * parkPropNames.length) | 0];
        const img = AssetLib.images['prop_' + name];
        if (!img) continue;
        props.push({ x: isoX(i, j) + rnd(-26, 26), y: isoY(i, j) + rnd(-10, 10), img, s: 1 });
      }
    }
    // props sprinkled on block edges (never on building footprints or parks)
    const propNames = ['Tree_1', 'Bench_Wooden', 'Hydrant_1', 'Wheelie_Bin_1A', 'Street_Light_1',
      'Dumpster_1', 'Traffic_Light_1', 'Billboard_1', 'Palm_1', 'Carton_Box_1'];
    for (let n = 0; n < 60; n++) {
      const i = (Math.random() * GRID_W) | 0, j = (Math.random() * GRID_H) | 0;
      if (isRoad(i, j) || insideBuilding(i, j) || parkTiles.has(j * GRID_W + i)) continue;
      const name = propNames[(Math.random() * propNames.length) | 0];
      const img = AssetLib.images['prop_' + name];
      if (!img) continue;
      props.push({ x: isoX(i, j) + rnd(-30, 30), y: isoY(i, j) + rnd(-14, 14), img, s: 1 });
    }

    // parked cars along road strips (14 cars placed on road tiles)
    cars = [];
    for (let n = 0; n < 14; n++) placeParkedCar();
    // ambient traffic: cars driving the road grid, replenished at map edges
    trafficSpawnCd = 0;
    for (let n = 0; n < TRAFFIC_TARGET; n++) spawnTrafficCar();

    // pedestrians on roads/sidewalks
    peds = [];
    // rigged civilian: walks its circuit swaying on the bone-walk clip
    riggedPed = null;
    for (let n = 0; n < 18; n++) spawnPed(true);

    particles = [];
    floaters = [];
    setupPolice();
    // spawn the monster on a road tile near the city center (roads are always walkable)
    let mi = GRID_W / 2, mj = GRID_H / 2;
    outer: for (let rad = 0; rad < 8; rad++) {
      for (let a = 0; a < 16; a++) {
        const ci = Math.round(GRID_W / 2 + Math.cos(a / 16 * Math.PI * 2) * rad);
        const cj = Math.round(GRID_H / 2 + Math.sin(a / 16 * Math.PI * 2) * rad);
        if (ci > 0 && cj > 0 && ci < GRID_W && cj < GRID_H && isRoad(ci, cj)) { mi = ci + 0.5; mj = cj + 0.5; break outer; }
      }
    }
    monster = {
      i: mi, j: mj, dir: 0, animT: 0, state: 'idle',
      punchT: 0, kickT: 0, attack: null, held: null, eatT: 0, moving: false,
      throwT: 0, throwReleased: true,   // throw windup clock (js/throwfx.js)
      // climbing / rooftop state
      on: 'ground',            // ground | climb | roof | fall
      z: 0,                    // elevation above ground, screen px
      vz: 0,                   // vertical velocity while falling (screen px/s)
      wvx: 0, wvy: 0,          // horizontal drift while airborne (tiles/s)
      b: null,                 // building ref (climb target / roof underfoot)
      climbT: 0, clStart: null, clEnd: null
    };
    cam.x = isoX(monster.i, monster.j) - canvas.width / 2;
    cam.y = isoY(monster.i, monster.j) - canvas.height / 2;
  }

  function rand(prefix) { // pick random preloaded tile image named prefix<k>
    let n = 0;
    while (AssetLib.images['tile_' + prefix + n]) n++;
    return AssetLib.images['tile_' + prefix + ((Math.random() * n) | 0)];
  }
  function rnd(a, b) { return a + Math.random() * (b - a); }

  // Test if the sprite's bottom edge visually extends onto any road tile.
  // The sprite is anchored at iso(bx+fw, by+fh) with bottom-CENTER, so its
  // base extends ±spriteW/2 in screen-x from the anchor. At the SE vertex
  // the diamond is just a point, so the sprite is wider than the diamond
  // there — it can spill onto adjacent road strips even when the footprint
  // is clean. Sample the base band and reject if any sampled tile is road.
  function spriteOverlapsRoad(bx, by, fw, fh, spriteW) {
    const ax = isoX(bx + fw, by + fh);
    const ay = isoY(bx + fw, by + fh);
    const halfW = spriteW / 2;
    const step = 4;
    for (let x = ax - halfW; x <= ax + halfW; x += step) {
      for (let y = ay - 4; y <= ay + 4; y += 2) {
        const t = screenToIso(x, y);
        const ti = Math.floor(t.i), tj = Math.floor(t.j);
        if (ti >= 0 && ti < GRID_W && tj >= 0 && tj < GRID_H && isRoad(ti, tj)) {
          return true;
        }
      }
    }
    return false;
  }

  function placeBuilding(bx, by, fw, fh, avoid, small) {
    // footprints must stay inside the grid and never touch a road strip
    for (let i = bx; i < bx + fw; i++) for (let j = by; j < by + fh; j++) {
      if (i < 0 || j < 0 || i >= GRID_W || j >= GRID_H || isRoad(i, j)) return null;
    }
    const list = small ? (M.smallBuildings || []) : M.buildings;
    if (!list.length) return null;
    const key = small ? 'sbld_' : 'bld_';
    const idx = small ? ((Math.random() * list.length) | 0) : iso.weightedBuildingIndex(list, Math.random);
    const wantVox = !small && voxForceOnce;   // voxel prototype: force brownold_master_1
    for (let t = 0; t < 6; t++) {
      const cand = wantVox ? VOX_IDX : (idx + t) % list.length;
      let ok = true;
      if (avoid) for (const o of avoid) if (o && rectOverlap(bx, by, fw, fh, o)) ok = false;
      if (!ok) continue;
      const info = list[cand];
      const hp = Math.round(60 + info.h * 1.2);
      const img = AssetLib.images[key + cand];
      // rooftop height in screen px above the footprint bottom vertex (matches draw scale)
      const base = small ? SMALL_BLD_SCALE : BLD_SCALE;
      // sprite may never be wider than its footprint diamond minus a margin —
      // otherwise tall/wide art spills over the block edge into the road
      const fitW = (fw + fh) * 64 * 0.92 / img.width;
      const s = Math.min(base, fitW);
      // Walkable height is the vertical wall height at the roof's measured
      // front corner; image height alone incorrectly includes roof depth.
      const roofH = img && info.roofFrontY !== undefined
        ? (img.height - info.roofFrontY) * s : img ? img.height * s * 0.97 : 120;
      // placement guard: reject if the sprite's bottom edge would visually
      // overlap a road tile (the footprint is already road-free; this catches
      // the case where the sprite is wider than the diamond at the SE anchor).
      if (spriteOverlapsRoad(bx, by, fw, fh, img.width * s)) continue;
      // Per-asset source-pixel slots match the actual window rectangles. Small
      // panes remain damage/fire targets but never spawn an occupant.
      const windows = [];
      if (info.windows && info.windows.length) {
        for (const sl of info.windows) {
          windows.push(window.UproarWindows.fromSource(sl, img, s, Math.random));
        }
      } else if (!small) {
        const floors = Math.max(1, Math.min(6, Math.round((img.height * s * 0.6) / 44)));
        const colsPerFace = Math.max(2, Math.min(4, Math.round((img.width * s) / 150)));
        for (const face of ['S', 'E'])
          for (let row = 0; row < floors; row++)
            for (let col = 0; col < colsPerFace; col++)
              windows.push({ face, row, col, floors, occ: Math.random() < 0.42, eaten: false });
      }
      const doors = (info.doors || []).map(sl => window.UproarWindows.fromSource(sl, img, s, Math.random));
      if (wantVox) voxForceOnce = false;       // consumed only on a real placement
      return { imgIndex: cand, small: !!small, s, bx, by, fw, fh, hp, maxHp: hp, dead: false,
        fallT: 0, roofH, roofFrontY: info.roofFrontY, windows, doors,
        // story-banded structural damage (js/stories.js): N stories derived
        // from the walkable facade height; per-story damage pools.
        stories: window.UproarStories.initStories(roofH),
        // canonical anchor: the bottom/front vertex (SE corner) — same point the
        // draw/rubble/occlusion systems already use. Keeping cx/cy here means
        // hit math, particle spawn, rubble ellipse, and culling all line up
        // with where the building's base is actually drawn (not the center).
        cx: isoX(bx + fw, by + fh), cy: isoY(bx + fw, by + fh),
        // sprite width in screen px (used by culling and the placement guard).
        spriteW: img.width * s, spriteH: img.height * s };
    }
    return null;
  }
  function rectOverlap(ax, ay, aw, ah, o) {
    return ax < o.bx + o.fw && ax + aw > o.bx && ay < o.by + o.fh && ay + ah > o.by;
  }
  // Logical footprint center for combat and debris. The visual cx/cy anchor is
  // the bottom/front vertex; using that corner for radial hit tests would make
  // south/west facade attacks miss despite the monster touching the building.
  function buildingCenter(b) {
    return { x: isoX(b.bx + b.fw / 2, b.by + b.fh / 2), y: isoY(b.bx + b.fw / 2, b.by + b.fh / 2) };
  }
  function buildingAt(i, j) {
    for (const b of buildings) {
      // dead buildings collapse to WALKABLE rubble — but while the pancake
      // collapse is still crushing (age < 0.70 s) the footprint keeps blocking
      // ordinary ground movement (docs/collapse-pancake.md).
      if (b.dead && !window.UproarCollapse.footprintBlocking(b.collapseAge || 0)) continue;
      if (i >= b.bx && i < b.bx + b.fw && j >= b.by && j < b.by + b.fh) return b;
    }
    return null;
  }
  function insideBuilding(i, j) { return !!buildingAt(Math.floor(i), Math.floor(j)); }

  function placeParkedCar() {
    for (let t = 0; t < 40; t++) {
      const i = (Math.random() * GRID_W) | 0, j = (Math.random() * GRID_H) | 0;
      if (!isRoad(i, j)) continue;
      const dirVert = (i % 4 === 3) && !(j % 4 === 3); // north-south strip vs east-west strip
      const name = CIVILIAN_CARS[(Math.random() * CIVILIAN_CARS.length) | 0];
      const info = M.cars[name];
      if (!info || !AssetLib.images['car_' + name]) continue;
      cars.push({ name, info, img: AssetLib.images['car_' + name],
        i: i + 0.5 + (dirVert ? rnd(-0.15, 0.15) : 0), j: j + 0.5 + (dirVert ? 0 : rnd(-0.15, 0.15)),
        vert: dirVert, held: false, flying: false, vx: 0, vy: 0, z: 0, dead: false });
      return;
    }
  }

  // ---------- ambient traffic: civilian cars driving on the road grid ----------
  // Edge spawn: a car appears on a border road tile heading into the map.
  // Vertical strips (i%4===3) run north-south, horizontal strips (j%4===3)
  // run east-west — same axis convention as placeParkedCar's vert flag.
  function spawnTrafficCar() {
    if (cars.filter(c => c.driving).length >= TRAFFIC_HARD_CAP) return false;
    if (cars.length >= TRAFFIC_GARAGE_CAP) return false;
    const name = CIVILIAN_CARS[(Math.random() * CIVILIAN_CARS.length) | 0];
    const info = M.cars[name], img = AssetLib.images['car_' + name];
    if (!info || !img) return false;
    for (let t = 0; t < 20; t++) {
      const vert = Math.random() < 0.5;
      let i, j, di, dj;
      if (vert) {
        i = 3 + 4 * ((Math.random() * 5) | 0);           // 3,7,11,15,19
        if (i >= GRID_W) continue;
        const south = Math.random() < 0.5;
        j = south ? 0 : GRID_H - 1; dj = south ? 1 : -1; di = 0;
      } else {
        j = 3 + 4 * ((Math.random() * 3) | 0);           // 3,7,11
        if (j >= GRID_H) continue;
        const east = Math.random() < 0.5;
        i = east ? 0 : GRID_W - 1; di = east ? 1 : -1; dj = 0;
      }
      if (!isRoad(i, j)) continue;
      const pi = i + 0.5, pj = j + 0.5;
      let crowded = false;
      for (const c of cars) if (Math.hypot(c.i - pi, c.j - pj) < 1.0) { crowded = true; break; }
      if (crowded) continue;
      const c = { name, info, img, i: pi, j: pj, vert, held: false, flying: false, vx: 0, vy: 0, z: 0, dead: false,
        driving: true, traffic: true, di, dj, ti: i, tj: j, fleeT: 0, panicT: 0, honkT: 0 };
      trafficPickNext(c);
      if (c.despawn) continue;                 // inbound straight already off-map (shouldn't happen)
      cars.push(c);
      return true;
    }
    return false;
  }

  // Choose the car's next target tile: prefer straight (65%), otherwise turn at
  // intersections. Turns only succeed where the perpendicular tile is road, i.e.
  // at the grid's (i%4===3, j%4===3) crossings. No candidates -> map edge -> despawn.
  function trafficPickNext(c) {
    const cands = [];
    const dirs = [{ di: c.di, dj: c.dj }, { di: c.dj, dj: c.di }, { di: -c.dj, dj: -c.di }];
    for (const d of dirs) {
      const ni = c.ti + d.di, nj = c.tj + d.dj;
      if (ni < 0 || nj < 0 || ni >= GRID_W || nj >= GRID_H) continue;
      if (!isRoad(ni, nj)) continue;
      cands.push(d);
    }
    if (!cands.length) { c.despawn = true; return; }
    let pick;
    const straightOk = cands.some(d => d.di === c.di && d.dj === c.dj);
    if (straightOk && Math.random() < 0.65) pick = cands[0];
    else pick = cands[(Math.random() * cands.length) | 0];
    c.di = pick.di; c.dj = pick.dj;
    c.ti += pick.di; c.tj += pick.dj;
  }

  function spawnPed(anywhere, at) {
    let i, j, t = 0;
    if (at) { i = at.i; j = at.j; }
    else do { i = Math.random() * GRID_W; j = Math.random() * GRID_H; }
    while (insideBuilding(i, j) && ++t < 30);
    const useVariant = PED_VARIANTS.length && Math.random() < 0.65;
    peds.push({ i, j, dir: (Math.random() * 8) | 0, animT: 0, state: 'wander',
      speed: rnd(0.5, 0.9), deadT: 0, vx: 0, vy: 0,
      vimg: useVariant ? PED_VARIANTS[(Math.random() * PED_VARIANTS.length) | 0] : null });
  }

  function setupPolice() {
    police = { name: 'PixelWheels_PoliceCar', i: 3.5, j: 0.5, di: 0, dj: 1, img: AssetLib.images['car_PixelWheels_PoliceCar'],
      lightsImg: AssetLib.images['car_PixelWheels_PoliceCar_Lights'],
      info: M.cars['PixelWheels_PoliceCar'], dead: false, respawn: 0 };
  }

  // ---------- input ----------
  window.addEventListener('keydown', (e) => {
    if (!assetsReady) return;
    keys[e.code] = true;
    if (e.code === 'Enter' && state.mode === 'title') startGame();
    if (e.code === 'KeyR') startGame();
    if (state.mode === 'cleared') {
      if (e.code === 'Enter') nextBlock(false);
      if (e.code === 'Space') nextBlock(true);
      return;
    }
    if (e.code === 'KeyH' && state.mode !== 'title') toggleHelp();
    if (e.code === 'KeyG' && state.mode !== 'title') { rigVisible = !rigVisible; addFloater(isoX(monster.i, monster.j), isoY(monster.i, monster.j) - 200, rigVisible ? 'SKELETON ON' : 'SKELETON OFF', '#9ecbff'); }
    if (e.code === 'KeyM' && state.mode !== 'title') { const unmuted = SFX.toggle(); addFloater(isoX(monster.i, monster.j), isoY(monster.i, monster.j) - 200, unmuted ? 'SOUND ON' : 'SOUND OFF', '#9aa0a6'); }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  canvas.addEventListener('mousedown', () => { if (!assetsReady) return; if (state.mode === 'title') startGame(); else if (state.mode === 'won' || state.mode === 'over') startGame(); });

  function toggleHelp() {
    if (state.mode === 'paused') { state.mode = 'play'; SFX.music(true); overlayText.textContent = overlayText.dataset.help; overlay.classList.add('hidden'); return; }
    if (state.mode === 'play') {
      SFX.music(false);
      state.mode = 'paused';
      overlayText.textContent = 'PAUSED\n\n' + overlayText.dataset.help;
      goText.textContent = '— H TO RESUME —';
      overlay.classList.remove('hidden');
    }
  }
  function startGame() {
    overlay.classList.add('hidden');
    // restore the controls help text — gameOver/checkWin/blockCleared overwrite
    // overlayText.textContent and dataset.help, so a subsequent PAUSED overlay
    // would otherwise prepend 'PAUSED' to a stale WIN/DEATH message.
    overlayText.textContent = overlayText.dataset.help;
    SFX.ensure(); SFX.play('start'); SFX.music(true);
    state.mode = 'play';
    state.score = 0;
    state.health = 100;
    state.time = 0;
    state.blockT = 90;
    state.blockDur = 90;
    state.block = 1;
    state.quota = 8;
    state.pressure = 0;
    state.bonus = 1;
    state.banked = 0;
    state.killedBlock = 0;
    genWorld();
  }

  // ---------- update ----------
  function collideWorld(ni, nj) {
    const r = 0.28;
    for (const di of [-r, r]) for (const dj of [-r, r]) {
      if (ni + di < 0.2 || nj + dj < 0.2 || ni + di > GRID_W - 0.2 || nj + dj > GRID_H - 0.2) return true;
      const b = buildingAt(Math.floor(ni + di), Math.floor(nj + dj));
      // alive buildings and mid-collapse footprints both obstruct movement
      if (b && (!b.dead || window.UproarCollapse.footprintBlocking(b.collapseAge || 0))) return true;
    }
    return false;
  }

  // ---------- climbing / rooftop (manual, Rampage-style) ----------
  function startClimb(b, fromI, fromJ) {
    const m = monster;
    m.on = 'climb';
    m.b = b;
    m.z = 0;
    m.state = 'climb';
    // which face did we approach? snap to the nearest facade edge line
    let e1, e2;
    if (fromI < b.bx) e1 = { i: b.bx, j: b.by + 0.15 }, e2 = { i: b.bx, j: b.by + b.fh - 0.15 };
    else if (fromI > b.bx + b.fw - 1) e1 = { i: b.bx + b.fw - 1, j: b.by + 0.15 }, e2 = { i: b.bx + b.fw - 1, j: b.by + b.fh - 0.15 };
    else if (fromJ < b.by) e1 = { i: b.bx + 0.15, j: b.by }, e2 = { i: b.bx + b.fw - 0.15, j: b.by };
    else e1 = { i: b.bx + 0.15, j: b.by + b.fh - 1 }, e2 = { i: b.bx + b.fw - 0.15, j: b.by + b.fh - 1 };
    m.e1 = e1; m.e2 = e2;
    // start at the u along the face nearest our ground position
    const proj = fromI < b.bx || fromI > b.bx + b.fw - 1
      ? (fromJ - e1.j) / Math.max(0.001, (e2.j - e1.j))
      : (fromI - e1.i) / Math.max(0.001, (e2.i - e1.i));
    m.clU = Math.max(0, Math.min(1, proj));
    m.i = e1.i + (e2.i - e1.i) * m.clU;
    m.j = e1.j + (e2.j - e1.j) * m.clU;
    // face the facade we are gripping: 8-way facing toward the building center
    // so the articulated climb pose reads as chest-to-the-wall.
    const bc = buildingCenter(b);
    m.dir = dirFromVec(bc.x - isoX(m.i, m.j), bc.y - isoY(m.i, m.j));
    keys.Space = false;
  }

  // scripted hoist over the roof lip — replaces the old instant roof snap
  function startTopOut() {
    const m = monster;
    m.on = 'topout';
    m.state = 'topout';
    m.toT = 0;
    m.toDur = 0.42;
    m.toFrom = { i: m.i, j: m.j };
    const inward = facingWorld(); // monster.dir points at the facade
    const fl = Math.hypot(inward.i, inward.j) || 1;
    const tgt = iso.clampRoofPoint(m.b, m.i + inward.i / fl * 0.6, m.j + inward.j / fl * 0.6);
    m.toI = tgt.i;
    m.toJ = tgt.j;
  }

  function startFall(vz, wvx, wvy) {
    const m = monster;
    // remember the roof a fall starts from: the origin roof can never be
    // re-landed on until GROM has left its footprint (prevents a hop
    // "off" the roof from boomeranging straight back onto it)
    m.fallFromB = (m.on === 'roof' && m.b) ? m.b : null;
    m.leftFallOrigin = !m.fallFromB;
    m.on = 'fall';
    m.vz = vz;
    m.wvx = wvx; m.wvy = wvy;
    m.b = null;
  }

  function clampToRoof(m) {
    const p = iso.clampRoofPoint(m.b, m.i, m.j);
    m.i = p.i;
    m.j = p.j;
  }

  // roof at same height adjacent to the current one, reachable from tile (ni, nj)?
  function adjacentRoof(ni, nj) {
    const m = monster;
    for (const b of buildings) {
      if (b.dead || b === m.b) continue;
      if (Math.abs(b.roofH - m.b.roofH) > 40) continue;
      if (ni > b.bx - 0.45 && ni < b.bx + b.fw + 0.45 && nj > b.by - 0.45 && nj < b.by + b.fh + 0.45) {
        return b;
      }
    }
    return null;
  }

  function startAttack(kind) {
    const m = monster;
    if (m.attack || (kind === 'punch' ? m.punchT : m.kickT) > 0) return false;
    const duration = kind === 'kick' ? 16 / 24 : 10 / 24;
    m.attack = { kind, t: 0, contact: kind === 'kick' ? 4 / 24 : 2 / 24,
      duration, hit: false };
    if (kind === 'kick') m.kickT = duration; else m.punchT = duration;
    m.state = kind;
    return true;
  }

  function updateAttack(dt) {
    const m = monster;
    m.punchT = Math.max(0, m.punchT - dt);
    m.kickT = Math.max(0, m.kickT - dt);
    // throw windup clock: the projectile launches on the release frame
    if (m.throwT > 0) {
      m.throwT = Math.max(0, m.throwT - dt);
      if (!m.throwReleased && m.throwT <= window.UproarThrowFx.TL.follow) {
        m.throwReleased = true;
        throwCar();                 // whoosh + flight begin at the hurl frame
        state.shake = Math.max(state.shake, 3);
      }
    }
    if (!m.attack) return;
    m.attack.t += dt;
    if (!m.attack.hit && m.attack.t >= m.attack.contact) {
      m.attack.hit = true;
      doAttack(m.attack.kind); // damage lands on the visible contact frame
    }
    if (m.attack.t >= m.attack.duration) m.attack = null;
  }

  function updateMonster(dt) {
    const m = monster;
    updateAttack(dt);

    if (m.on === 'topout') {
      // smoothstep hoist from the facade onto the roof plane, with a crouch
      // landing (see the topout pose in drawMonster) — no teleport feel.
      m.state = 'topout';
      m.toT += dt;
      const t = Math.min(1, m.toT / m.toDur);
      const e = t * t * (3 - 2 * t);
      m.i = m.toFrom.i + (m.toI - m.toFrom.i) * e;
      m.j = m.toFrom.j + (m.toJ - m.toFrom.j) * e;
      m.z = m.b.roofH + Math.sin(t * Math.PI) * 14; // small arc over the lip
      if (t >= 1) {
        m.on = 'roof';
        m.state = 'idle';
        clampToRoof(m);
        // match the drawn roof plane exactly so the hand-off has no pop
        const roofImg = AssetLib.images[iso.buildingImageKey(m.b)];
        m.z = roofImg ? isoY(m.i, m.j) - iso.roofSurfaceY(m.b, isoY(m.i, m.j), roofImg)
          : m.b.roofH;
        SFX.play('stomp');
        state.shake = 4;
        puff(isoX(m.i, m.j), isoY(m.i, m.j) - m.z, 7, '#8a8f98');
        addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - m.z - 60, 'ON THE ROOF!', '#7dff5a');
      }
      return;
    }

    if (m.on === 'ride') {
      // riding the pancake collapse down: support height is advanced by
      // updateCollapse (band-stack displacement); SPACE jumps away early.
      m.state = 'idle';
      m.animT += dt * 3;
      if (keys.Space) { keys.Space = false; m.rideB = null; startFall(160, 0, 0); return; }
      return;
    }

    if (m.on === 'climb') {
      // manual facade climbing: W/S climb, A/D shuffle, SPACE jumps off
      m.state = 'climb';
      const chewPause = m.eatT > 0 ? 0.7 : 1; // stall briefly while chewing
      let dz = 0;
      if (keys.KeyW) dz = 95 * dt * chewPause;
      if (keys.KeyS) dz = -110 * dt * chewPause;
      m.eatT = Math.max(0, (m.eatT || 0) - dt);
      if (dz !== 0) m.animT += dt * 7;
      m.z = Math.max(0, Math.min(m.b.roofH, m.z + dz));
      // A/D slide along the facade edge
      const slide = (keys.KeyA ? -1 : 0) + (keys.KeyD ? 1 : 0);
      if (slide !== 0) {
        const len = Math.hypot(m.e2.i - m.e1.i, m.e2.j - m.e1.j) || 1;
        m.clU = Math.max(0, Math.min(1, m.clU + slide * dt * 1.4 / len));
        m.i = m.e1.i + (m.e2.i - m.e1.i) * m.clU;
        m.j = m.e1.j + (m.e2.j - m.e1.j) * m.clU;
      }
      // jumping off
      if (keys.Space) { keys.Space = false; startFall(120, 0, 0); return; }
      // punch/kick the facade right where the monster hangs (doAttack climb branch)
      if (keys.KeyZ || keys.KeyJ) startAttack('punch');
      else if (keys.KeyX || keys.KeyK) startAttack('kick');
      // eat people through the windows as we pass them
      if (m.b.windows && m.eatT <= 0) {
        for (const w of m.b.windows) {
          if (!w.occ || w.eaten) continue;
          const wv = windowScreenPos(m.b, w, m.b.small ? 52 : 64, 0, 0).v;
          if (Math.abs(m.z - wv) < 26) {
            w.eaten = true;
            state.score += 300;
            m.eatT = 0.45; // pause to chew
            SFX.play('chomp'); SFX.play('roar');
            state.shake = 4;
            puff(isoX(m.i, m.j), isoY(m.i, m.j) - m.z - 20, 6, '#ffd166');
            addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - m.z - 40, 'WINDOW SNACK +300', '#ffd166');
            break;
          }
        }
      }
      if (m.z >= m.b.roofH - 0.01) startTopOut();
      if (m.z <= 0 && !keys.KeyW) { m.on = 'ground'; m.b = null; }
      return;
    }

    if (m.on === 'fall') {
      const zPrev = m.z;             // fall must CROSS the roof plane from above
      m.vz -= 950 * dt;
      m.z += m.vz * dt;
      m.i += m.wvx * dt; m.j += m.wvy * dt;
      m.state = 'fall';
      m.animT += dt * 4;
      m.i = Math.max(0.2, Math.min(GRID_W - 0.2, m.i));
      m.j = Math.max(0.2, Math.min(GRID_H - 0.2, m.j));
      if (m.vz < 0) {
        // landing on another rooftop? (crossing check + origin-roof guard)
        const b = buildingAt(Math.floor(m.i), Math.floor(m.j));
        if (m.fallFromB && b !== m.fallFromB) m.leftFallOrigin = true;
        if (b && !b.dead && iso.roofLandingHit(m.z, zPrev, b.roofH) &&
            (b !== m.fallFromB || m.leftFallOrigin)) {
          m.on = 'roof'; m.b = b; m.z = b.roofH; clampToRoof(m);
          puff(isoX(m.i, m.j), isoY(m.i, m.j) - 10, 6, '#8a8f98');
          state.shake = 4;
          return;
        }
      }
      if (m.z <= 0) {
        m.z = 0;
        const fallPx = -m.vz;
        m.on = 'ground';
        m.wvx = m.wvy = 0; m.vz = 0;
        SFX.play('stomp');
        state.shake = 6;
        puff(isoX(m.i, m.j), isoY(m.i, m.j), 8, '#8a8f98');
        if (fallPx > 380) { // only high falls hurt, lightly
          const dmg = Math.min(15, Math.round((fallPx - 380) * 0.03));
          if (dmg > 0) {
            state.health -= dmg;
            SFX.play('hurt');
            addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - 60, 'OUCH -' + dmg, '#ff5f5f');
            if (state.health <= 0 && state.mode === 'play') gameOver();
          }
        }
      }
      return;
    }

    let sx = 0, sy = 0;
    if (keys.KeyW || keys.ArrowUp) sy -= 1;
    if (keys.KeyS || keys.ArrowDown) sy += 1;
    if (keys.KeyA || keys.ArrowLeft) sx -= 1;
    if (keys.KeyD || keys.ArrowRight) sx += 1;
    m.moving = sx !== 0 || sy !== 0;

    if (m.on === 'roof') {
      m.state = m.moving ? 'walk' : 'idle';
      m.animT += dt * (m.moving ? 9 : 3);
      if (m.moving) {
        const len = Math.hypot(sx, sy); sx /= len; sy /= len;
        m.dir = dirFromVec(sx, sy);
        const w = worldStep(sx, sy, 260, dt);
        const ni = m.i + w.wi, nj = m.j + w.wj;
        const b = m.b;
        if (ni > b.bx - 0.2 && ni < b.bx + b.fw + 0.2 && nj > b.by - 0.2 && nj < b.by + b.fh + 0.2) {
          m.i = ni; m.j = nj; // stays on this rooftop
        } else {
          const nb = adjacentRoof(ni, nj);
          if (nb) { m.b = nb; m.i = ni; m.j = nj; clampToRoof(m); }
          else { startFall(0, w.wi / dt, w.wj / dt); return; } // walked off the edge
        }
      }
      // SPACE on roof: jump off — the hop always leaves the roof (facing
      // into/along the building drifts outward over the nearest edge)
      if (keys.Space) {
        keys.Space = false;
        const fw = facingWorld();
        const dr = iso.roofJumpDrift(fw.i, fw.j, m.i, m.j, m.b);
        startFall(210, dr.i * 3.4, dr.j * 3.4); // small hop outward
      }
      if (keys.KeyZ || keys.KeyJ) startAttack('punch');
      else if (keys.KeyX || keys.KeyK) startAttack('kick');
      return;
    }

    // ground state
    if (m.moving) {
      const len = Math.hypot(sx, sy); sx /= len; sy /= len;
      m.dir = dirFromVec(sx, sy);
      const w = worldStep(sx, sy, 300, dt);
      const okI = !collideWorld(m.i + w.wi, m.j);
      const okJ = !collideWorld(m.i, m.j + w.wj);
      if (okI) m.i += w.wi;
      if (okJ) m.j += w.wj;
      // SPACE into a building facade -> climb it. Probe the blocked tile and
      // nearby points (big steps can overshoot a single probe far past the wall)
      if ((!okI || !okJ) && keys.Space) {
        const len = Math.hypot(w.wi, w.wj) || 1;
        const ndi = w.wi / len, ndj = w.wj / len;
        let target = null;
        for (const dist of [0.35, 0.6, 0.9, 1.3, 1.8, 2.4, 3.0]) {
          target = buildingAt(Math.floor(m.i + ndi * dist), Math.floor(m.j + ndj * dist));
          if (target && !target.dead) break;
        }
        if (target) { startClimb(target, m.i, m.j); return; }
        keys.Space = false;
      }
      m.animT += dt * 9;
      m.state = 'walk';
      m.stepT = (m.stepT || 0) + dt;
      if (m.stepT > 0.42) { m.stepT = 0; SFX.play('stomp'); }
    } else { m.animT += dt * 3; m.state = 'idle'; }

    if (keys.KeyZ || keys.KeyJ) startAttack('punch');
    else if (keys.KeyX || keys.KeyK) startAttack('kick');

    // interaction: grab / throw / eat
    if (keys.KeyE) { keys.KeyE = false; interact(); }

    // squish pedestrians by walking over them (only if they aren't about to be eaten)
    if (m.on === 'ground') {
      for (const p of peds) {
        if (p.state === 'dead' || p.state === 'eaten') continue;
        if (Math.hypot(p.i - m.i, p.j - m.j) < 0.55) { if (monster.eatT <= 0) squishPed(p, false); }
      }
    } else {
      for (const p of peds) { // crushed while airborne overhead is impossible; squash on fall
        if (p.state === 'dead' || p.state === 'eaten') continue;
        if (m.on === 'fall' && m.z < 40 && Math.hypot(p.i - m.i, p.j - m.j) < 0.7) squishPed(p, false);
      }
    }
  }

  function facingWorld() {
    const d = DIRS[monster.dir];
    return iso.screenDirToWorld(d[0], d[1]);
  }

  function doAttack(kind) {
    const m = monster;
    const dmg = kind === 'kick' ? 60 : 32;
    m.state = kind;
    SFX.play(kind === 'kick' ? 'kick' : 'punch');
    state.shake = kind === 'kick' ? 7 : 4;

    // rooftop: punch DOWN into the building underfoot
    if (m.on === 'roof') {
      const b = m.b;
      if (b && !b.dead) {
        const center = buildingCenter(b);
        // roof punch-down lands on the top story (height context: the roofline)
        damageBuilding(b, Math.round(dmg * 1.3), center.x + rnd(-30, 30), center.y + rnd(-20, 20), b.roofH);
        puff(center.x + rnd(-40, 40), center.y - b.roofH * 0.4, 12, '#c9a17b');
        addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - m.z - 50, kind === 'kick' ? 'KICK DOWN!' : 'SMASH DOWN!', '#ff5f5f');
      } else {
        addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - m.z - 40, 'whiff', '#9aa0a6');
      }
      return;
    }
    // climbing: punch/kick the facade right where the monster hangs
    if (m.on === 'climb') {
      const b = m.b;
      if (b && !b.dead) {
        SFX.play('hit');
        // impact point at hand (punch) / foot (kick) height on the facade
        const hx = isoX(m.i, m.j);
        const hy = isoY(m.i, m.j) - m.z - (kind === 'kick' ? 60 : 130);
        // impact height on the facade = climb height + the same hand/foot
        // offset used for the visual impact point (kick low, punch high)
        const impactZ = m.z + (kind === 'kick' ? 60 : 130);
        damageBuilding(b, Math.round(dmg * 0.9), hx, hy, impactZ);
        punchFacadeHole(b, hx, hy, kind === 'kick' ? 26 : 18);
        // smash an occupied window at his hands if one is in reach
        if (b.windows) {
          const hxs = isoX(m.i, m.j) - cam.x, hys = isoY(m.i, m.j) - cam.y - m.z;
          for (const w of b.windows) {
            if (!w.occ || w.eaten) continue;
            const wp = windowScreenPos(b, w, b.small ? 52 : 64, cam.x, cam.y);
            if (Math.hypot(wp.x - hxs, wp.y - hys) < 60) {
              w.eaten = true;
              state.score += 300;
              SFX.play('splat');
              puff(wp.x + cam.x, wp.y + cam.y, 8, '#ffd166');
              addFloater(wp.x, wp.y - 30, 'SMASHED +300', '#ff9e00');
              m.eatT = 0.35;
              break;
            }
          }
        }
      }
      return;
    }
    if (m.on !== 'ground') return; // no attacks mid-fall

    const reach = kind === 'kick' ? 1.15 : 0.9;
    const fw = facingWorld();
    const fl = Math.hypot(fw.i, fw.j) || 1;
    const hx = m.i + fw.i / fl * reach, hy = m.j + fw.j / fl * reach;
    m.state = kind;
    state.shake = kind === 'kick' ? 7 : 4;
    let hit = false;
    // buildings (compare in screen space, hit point slightly above ground)
    let bestB = null, bd = 1e9;
    for (const b of buildings) {
      if (b.dead) continue;
      const center = buildingCenter(b);
      const dx = center.x - isoX(hx, hy), dy = center.y + 30 - isoY(hx, hy);
      const d = Math.hypot(dx / (TILE_W / 2), dy / (TILE_H / 2));
      const tol = kind === 'kick' ? 1.9 : 1.55;
      if (d < tol && d < bd) { bd = d; bestB = b; }
    }
    // punching the facade can smash people through their windows
    if (bestB && bestB.windows) {
      const hx2 = isoX(hx, hy) - cam.x, hy2 = isoY(hx, hy) - cam.y;
      for (const w of bestB.windows) {
        if (!w.occ || w.eaten) continue;
        const wx = isoX(bestB.bx + bestB.fw, bestB.by + bestB.fh) - cam.x + w.dx, wy = isoY(bestB.bx + bestB.fw, bestB.by + bestB.fh) - cam.y + w.dy;
        if (Math.hypot(wx - hx2, wy - hy2) < 48) {
          w.eaten = true;
          state.score += 300;
          hit = true;
          SFX.play('splat');
          addFloater(wx, wy - 30, 'SMASHED +300', '#ff9e00');
          puff(wx + cam.x, wy + cam.y, 8, '#ffd166');
          break;
        }
      }
    }
    if (bestB) {
      // ground attacks carry an impact height: the strong KICK swings low and
      // threatens the foundation (story 0), the faster PUNCH lands at GROM's
      // raised-fist height (story 1 on any building with 2+ stories).
      damageBuilding(bestB, dmg, isoX(hx, hy), isoY(hx, hy) + 20,
        kind === 'kick' ? 12 : 40);
      hit = true;
    } else {
      // punching a mid-collapse building: the animation connects (a few chips
      // and a hit accent) but there is no HP, score or full particle burst —
      // collapse is committed (docs/collapse-pancake.md interaction rules).
      for (const b of buildings) {
        if (!b.dead || !b.collapsing) continue;
        const center = buildingCenter(b);
        const dx = center.x - isoX(hx, hy), dy = center.y + 30 - isoY(hx, hy);
        const d = Math.hypot(dx / (TILE_W / 2), dy / (TILE_H / 2));
        const tol = kind === 'kick' ? 1.9 : 1.55;
        if (d < tol) {
          SFX.play('hit');
          const px2 = isoX(hx, hy), py2 = isoY(hx, hy) + 20;
          for (let n = 0; n < 3 + ((Math.random() * 3) | 0); n++)
            emitChip(b, px2 + rnd(-14, 14), py2 - rnd(0, 30), false);
          puff(px2, py2, 2, '#ffffff');
          break;
        }
      }
    }
    // police
    if (police && !police.dead) {
      const d = Math.hypot(police.i - hx, police.j - hy);
      if (d < 1.1) { destroyPolice(); hit = true; }
    }
    // pedestrians in the arc
    for (const p of peds) {
      if (p.state !== 'wander' && p.state !== 'flee') continue;
      if (Math.hypot(p.i - hx, p.j - hy) < 0.7) { squishPed(p, true); hit = true; }
    }
    // puff even on miss
    puff(isoX(hx, hy), isoY(hx, hy) + 10, hit ? 14 : 5, hit ? '#ffd166' : '#8a8f98');
    if (hit) addFloater(isoX(hx, hy), isoY(hx, hy) - 30, kind === 'kick' ? 'KICK!' : 'SMASH!', '#ff5f5f');
  }

  // ---------- climb-punch facade holes ----------
  // A punch/kick mid-climb craters the wall at the impact point. Holes are
  // stored in facade-local screen px (offset from the building's SE anchor)
  // so they persist across camera moves and accumulate until collapse.
  function punchFacadeHole(b, px, py, r) {
    b.holes = b.holes || [];
    if (b.holes.length >= 48) return;
    // attribute the hole to its story band (facade-local y is negative upward)
    let story = 0;
    if (b.stories && b.roofH) {
      const n = b.stories.length, h = b.roofH / n;
      story = Math.max(0, Math.min(n - 1, Math.floor(-(py - isoY(b.bx + b.fw, b.by + b.fh)) / h)));
    }
    b.holes.push({
      x: px - isoX(b.bx + b.fw, b.by + b.fh),
      y: py - isoY(b.bx + b.fw, b.by + b.fh),
      r, seed: (b.holes.length * 137 + 13) % 997, story
    });
    for (let n = 0; n < 12; n++) {
      debris(px + rnd(-r * 0.6, r * 0.6), py + rnd(-r * 0.6, r * 0.6),
        ['#8a8f98', '#6e7278', '#c9a17b', '#4d4037'][(Math.random() * 4) | 0]);
    }
    SFX.play('crack');
  }

  function damageBuilding(b, dmg, px, py, impactZ) {
    if (b.dead) return;   // collapse committed: no further damage or score
    b.hp -= dmg;
    state.score += dmg * (state.bonus || 1);
    state.killedBlock = (state.killedBlock || 0);
    state.hitStop = 0.06;                       // micro freeze on every hit
    puff(px, py, 8, '#ffffff');                 // contact flash
    SFX.play('hit'); if (Math.random() < 0.6) SFX.play('crack');
    for (let n = 0; n < 10; n++) debris(px + rnd(-20, 20), py - rnd(10, 60), '#c9a17b');
    // story-banded damage (prototype): only when the caller carries an impact
    // height. Legacy call sites (impactZ undefined) keep the exact old path —
    // total HP and score only, no story accounting.
    if (impactZ !== undefined && b.stories) applyStoryHit(b, dmg, impactZ);
    if (b.hp <= 0 && !b.dead) collapseBuilding(b);
  }

  // ---------- story-banded structural consequences (js/stories.js) ----------
  // Accumulates the hit on the story the impact height lands in; story
  // damage can bleed total HP, destroy a story, and — for the bottom story —
  // trigger an immediate foundation-failure collapse. Score events keep
  // their existing values: bleed/sever HP loss is structural, not score.
  function applyStoryHit(b, dmg, impactZ) {
    const ST = window.UproarStories;
    const out = ST.hitStory(b.stories, dmg, b.maxHp, impactZ);
    const center = buildingCenter(b);
    if (out.bleed) b.hp -= out.bleed;
    if (out.destroyed) {
      // heavy-damage burst inside the destroyed story's facade band
      const band = ST.storyBand(b.roofH, out.story);
      const byy = isoY(b.bx + b.fw, b.by + b.fh) - (band.lo + band.hi) / 2;
      puff(center.x + rnd(-30, 30), byy, 16, '#c9a17b');
      SFX.play('crack'); SFX.play('stomp');
      if (out.foundation) {
        addFloater(center.x, center.y - 60, 'FOUNDATION FAILURE!', '#ffd166');
        b.hp = 0;                                // pancake via the normal path
      } else {
        addFloater(center.x, byy - 30, 'FLOOR ' + (out.story + 1) + ' DOWN!', '#ff5f5f');
        b.hp -= out.severBleed;                  // weakened: upper structure strains
        // effective height shrinks — but never while GROM is attached to this
        // building (roof/climb states assume a stable roofH; prototype scope).
        const m = monster;
        if (!(m && m.b === b && (m.on === 'roof' || m.on === 'climb' || m.on === 'topout')))
          b.roofH = Math.max(ST.STORY_PX, b.roofH - out.severDrop);
      }
    }
  }

  // ---------- pancake collapse (docs/collapse-pancake.md) ----------
  // standing -> collapsing (0.00-1.30 s real time) -> rubble. The +500 is
  // awarded once at trigger; damage/score on the building is disabled from
  // then on. The footprint keeps blocking movement until 0.70 s, then it is
  // walkable rubble.
  const DUST_CAP = 160;      // live dust puffs (global)
  const FRAG_CAP = 120;      // live solid fragments (global)
  let dustLive = 0, fragLive = 0;

  function collapseBuilding(b) {
    if (b.dead) return;                       // collapse is committed once
    const m = monster;
    b.dead = true;
    // voxel prototype (js/voxel.js): shatter into volume chunks instead of the
    // band-pancake. No collapse snapshot/plan — the timeline is just rubble
    // reveal + ballistic chunks, so b.collapsing stays false (updateCollapse
    // is the pancake driver) and b.collapseAge advances via the voxelShatter
    // branch in the update loop.
    const isVox = !!(b.voxel && b.voxel.canvas && window.UproarVoxel.ready);
    b.collapsing = !isVox;
    b.voxelShatter = isVox;
    b.collapseAge = 0;
    b.fallT = 0;
    state.score += 500 * (state.bonus || 1);
    state.killedBlock = (state.killedBlock || 0) + 1;
    state.shake = isVox ? 6 : 3;              // shatter hits harder than a crush onset
    SFX.play('collapse'); SFX.play('roar');
    if (isVox) {
      b.col = { pal: window.UproarVoxel.palette() }; // rubble colors = real voxel palette
      genCollapseRubble(b);                         // rubble exists from the start
      window.UproarVoxel.shatter(b, (c) => particles.push(c), rnd);
      const vx = isoX(b.bx + b.fw / 2, b.by + b.fh / 2), vy = isoY(b.bx + b.fw, b.by + b.fh);
      for (let n = 0; n < 8; n++) emitDust(vx + rnd(-60, 60), vy - rnd(0, 8), vy, true);
    } else {
      buildCollapseSnapshot(b);                 // cache appearance once
      genCollapseRubble(b);                     // rubble exists from the start
    }
    const center = buildingCenter(b);
    addFloater(center.x, center.y - 80, '+500 CRUNCH!', '#ffd166');
    // monster rides the collapse down (roof riders only; climbers are already
    // on the moving facade and drop with it). Preserve the attachment offset;
    // support height then follows the same band-stack displacement as the roof.
    if (m.on === 'roof' && m.b === b) {
      if (b.voxelShatter) {                  // shatter has no roof plane to ride
        m.b = null;
        startFall(120, 0, 0);
        addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - 40, 'RIDE IT DOWN!', '#ffd166');
      } else {
      const roofImg = AssetLib.images[iso.buildingImageKey(b)];
      m.rideZ0 = roofImg ? isoY(m.i, m.j) - iso.roofSurfaceY(b, isoY(m.i, m.j), roofImg)
        : m.b.roofH;
      m.on = 'ride';
      m.rideB = b;
      addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - m.rideZ0 - 40, 'RIDE IT DOWN!', '#ffd166');
      }
    } else if ((m.on === 'climb' || m.on === 'topout') && m.b === b) {
      m.b = null;
      startFall(60, 0, 0);
      addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - 40, 'RIDE IT DOWN!', '#ffd166');
    }
  }

  // Cache the building's current damaged appearance (base sprite + cracks +
  // holes + frozen windows/doors) into a tightly bounded offscreen canvas,
  // ONCE per collapse. No monster, hit flashes, health bar or ground shadow.
  function buildCollapseSnapshot(b) {
    const img = AssetLib.images[iso.buildingImageKey(b)];
    const s = b.s;
    const w = Math.ceil(img.width * s) + 16, h = Math.ceil(img.height * s) + 16;
    const snap = document.createElement('canvas');
    snap.width = w; snap.height = h;
    const c2 = snap.getContext('2d');
    c2.imageSmoothingEnabled = false;
    const ay = h - 8;                          // bottom-center anchor
    const ax = w / 2;
    c2.drawImage(img, ax - img.width * s / 2, ay - img.height * s, img.width * s, img.height * s);
    if (b.windows) drawWindowSet(b, ax, ay, c2, true);   // frozen (baked-in)
    drawDoors(b, ax, ay, c2);
    if (b.hp < b.maxHp * 0.7) drawCracks(b, ax, ay, c2);
    drawStoryDamage(b, ax, ay, c2);   // bake per-story damage into the snapshot
    if (b.holes && b.holes.length) drawHoles(b, ax, ay, c2);
    // per-type roof geometry: the cap is everything above the measured front
    // roof corner, so band 0 never cuts through the roof silhouette.
    const capH = Math.max(8, Math.round((b.roofFrontY !== undefined ? b.roofFrontY : img.height * 0.3) * s));
    const facadeH = Math.max(12, Math.round(img.height * s - capH));
    const bandCount = Math.max(3, Math.min(6, Math.round(facadeH / 16)));
    const plan = window.UproarCollapse.planBands(facadeH, bandCount);
    // rubble crest (8-14 px): the cap must pass below it by 0.70 s
    const rubbleCrest = 8 + rndSeed(b.bx * 17 + b.by * 31, 0, 6);
    const capTop52 = plan.totalH + capH;       // cap top above ground at burial start
    const burialDist = Math.max(4, capTop52 - rubbleCrest * 0.6);
    // facade/roof palette sampled from the snapshot pixels (chips/rubble colors)
    const px = c2.getImageData(0, 0, w, h).data;
    const sample = (sx2, sy2) => {
      const xi = Math.max(0, Math.min(w - 1, Math.round(sx2))), yi = Math.max(0, Math.min(h - 1, Math.round(sy2)));
      const o = (yi * w + xi) * 4;
      return 'rgb(' + px[o] + ',' + px[o + 1] + ',' + px[o + 2] + ')';
    };
    const shade = (cstr, k) => {
      const v = cstr.match(/\d+/g).map(Number);
      return 'rgb(' + v.map(x => Math.max(0, Math.min(255, Math.round(x + k)))).join(',') + ')';
    };
    const facadeC = sample(w / 2, ay - facadeH * 0.5);
    const roofC = sample(w / 2, ay - img.height * s + capH * 0.5);
    b.col = {
      snap, ay, capH, plan, rubbleCrest, burialDist,
      capSrcY: ay - img.height * s,
      pal: [facadeC, shade(facadeC, -30), shade(facadeC, 22), roofC, shade(roofC, -24), '#3f4550'],
      em: { b1: [], b2: [], roofFrags: 0, gritDone: false, impactDone: false, skirtT: 0 }
    };
  }

  // Rubble silhouette: generated ONCE, deterministic (seeded), 12-20 angular
  // chunks over the projected footprint diamond, facade/roof palette, 8-14 px
  // high, dark front contact edge. Revealed from ~0.18 s as material fails.
  function genCollapseRubble(b) {
    const em = b.col.pal;
    const chunks = [];
    const n = 12 + Math.floor(rndSeed(b.bx * 31 + b.by * 17 + 7, 0, 9));   // 12-20
    let k = 0, tries = 0;
    while (k < n && tries++ < 200) {
      const u = rndSeed(b.bx * 3 + k * 61 + tries, 0.05, 0.95);
      const v = rndSeed(b.by * 5 + k * 47 - tries, 0.05, 0.95);
      if (u + v > 1) continue;                  // stay inside the front diamond
      const x = (v * b.fh - u * b.fw) * HALF_W * 0.92;
      const y = -(u * b.fw + v * b.fh) * HALF_H * 0.92;
      const w2 = 6 + Math.floor(rndSeed(k * 13 + b.bx, 0, 9));
      const h2 = 4 + Math.floor(rndSeed(k * 29 + b.by, 0, 6));   // 8-14 px silhouette
      chunks.push({ x, y, w: w2, h: h2,
        color: em[(k * 7 + b.bx) % 5 === 0 ? 3 : (k * 3 + b.by) % 3] });
      k++;
    }
    chunks.sort((a, c) => a.y - c.y);           // rear first
    b.col.rubble = { chunks };
  }

  // pre-rendered dust stamps: stepped 3px pixel clusters, 3 flat shades,
  // no gradients/blur — made once at boot.
  const DUST_STAMPS = [];
  function makeDustStamps() {
    const shades = ['#b9b4a6', '#98938a', '#767268']; // light edge, midtone, dark core
    for (let s = 0; s < 5; s++) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 24;
      const c2 = cv.getContext('2d');
      for (let n = 0; n < 40; n++) {
        const a = rndSeed(s * 101 + n * 7, 0, Math.PI * 2);
        const d = Math.sqrt(rndSeed(s * 53 + n * 13, 0, 1)) * 10;
        const bx = 12 + Math.cos(a) * d, by = 12 + Math.sin(a) * d;
        c2.fillStyle = shades[d < 4.5 ? 2 : d < 8 ? 1 : 0];
        c2.fillRect(Math.round(bx / 3) * 3, Math.round(by / 3) * 3, 3, 3);
      }
      DUST_STAMPS.push(cv);
    }
  }
  makeDustStamps();

  // one dust puff at absolute screen (x, y); gy = ground depth for the painter queue
  function emitDust(x, y, gy, big) {
    if (dustLive >= DUST_CAP) return;          // saturated: suppress cosmetic
    dustLive++;
    const life = rnd(0.35, 0.65);
    particles.push({
      kind: 'dust', stamp: DUST_STAMPS[(Math.random() * DUST_STAMPS.length) | 0],
      x, y, gy, t: 0, life,
      w0: big ? rnd(10, 14) : rnd(6, 10), w1: big ? rnd(22, 28) : rnd(16, 28),
      vx: (18 + Math.random() * 27) * (Math.random() < 0.5 ? -1 : 1),   // 18-45 px/s lateral
      vy: -rnd(10, 25),                                                 // apparent rise
      alpha: rnd(0.55, 0.75)
    });
  }

  // one ballistic debris chip: 2x2 grit / 3x4 wall chip / 5x3 roof fragment,
  // palette colors, iso-projected ground plane + separate elevation.
  function emitChip(b, gx, gy, roofFrag) {
    if (fragLive >= FRAG_CAP) return;
    fragLive++;
    const pal = b.col ? b.col.pal : ['#8a8f98', '#c9a17b', '#4d4037'];
    particles.push({
      kind: 'chip',
      gx, gy,
      z: rnd(2, 10),
      vx: rnd(-65, 65), vy: -rnd(0, 30),        // ground-plane speed 25-65 px/s
      vz: rnd(45, 90), g: rnd(300, 450),
      w: roofFrag ? 5 : (Math.random() < 0.5 ? 2 : 3),
      h: roofFrag ? 3 : (Math.random() < 0.5 ? 2 : 4),
      color: roofFrag ? pal[3] : pal[(Math.random() * 3) | 0],
      shadow: !!roofFrag, bounced: false, life: rnd(1.0, 1.8)
    });
  }

  // ---------- throw impact explosion (budget math in js/throwfx.js) ----------
  // warm fire stamps: same stepped 3px cluster technique as DUST_STAMPS,
  // fire palette — made once at boot, no gradients/blur, no new assets
  const WARM_STAMPS = [];
  function makeWarmStamps() {
    const shades = ['#ffd166', '#ff9e00', '#c2542e']; // hot rim, mid flame, dark smoke core
    for (let s = 0; s < 4; s++) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 24;
      const c2 = cv.getContext('2d');
      for (let n = 0; n < 40; n++) {
        const a = rndSeed(s * 97 + n * 11, 0, Math.PI * 2);
        const d = Math.sqrt(rndSeed(s * 41 + n * 17, 0, 1)) * 10;
        const bx = 12 + Math.cos(a) * d, by = 12 + Math.sin(a) * d;
        c2.fillStyle = shades[d < 4.5 ? 2 : d < 8 ? 1 : 0];
        c2.fillRect(Math.round(bx / 3) * 3, Math.round(by / 3) * 3, 3, 3);
      }
      WARM_STAMPS.push(cv);
    }
  }
  makeWarmStamps();

  // one warm fire puff — shares the global DUST_CAP budget like emitDust
  function emitWarm(x, y, gy) {
    if (dustLive >= DUST_CAP) return;
    dustLive++;
    particles.push({
      kind: 'dust', stamp: WARM_STAMPS[(Math.random() * WARM_STAMPS.length) | 0],
      x, y, gy, t: 0, life: rnd(0.3, 0.5),
      w0: rnd(8, 12), w1: rnd(18, 26),
      vx: rnd(-60, 60), vy: -rnd(30, 70), alpha: rnd(0.7, 0.9)
    });
  }

  // arcade impact explosion at absolute screen (x, y) with ground depth gy.
  // scale 1 = full building hit (flash + fire + smoke + directional chips +
  // shockwave ring + boom), ~0.45 = ground/ped landing puff (small ring,
  // splat cue). Occupied-window/story damage routes through damageBuilding —
  // this is layered VFX only, never gameplay math.
  function impactExplosion(x, y, gy, scale, hvx, hvy) {
    const plan = window.UproarThrowFx.planImpact(scale);
    const TFX = window.UproarThrowFx.TL;
    const hl = Math.hypot(hvx || 0, hvy || 0) || 1;
    const sdx = ((hvx || 0) - (hvy || 0)) * HALF_W / hl;   // iso-projected throw dir
    const sdy = ((hvx || 0) + (hvy || 0)) * HALF_H / hl;
    particles.push({ kind: 'flash', x, y, t: 0, life: TFX.flash, w: plan.flashW });
    for (let n = 0; n < plan.fire; n++)
      emitWarm(x + rnd(-14, 14), y - rnd(0, 22), gy);
    for (let n = 0; n < plan.smoke; n++)
      emitDust(x + rnd(-18, 18), y - rnd(0, 16), gy, true);
    for (let n = 0; n < plan.chips; n++) {
      const sp = rnd(60, 150), a = rnd(-0.7, 0.7);
      particles.push({
        x, y: y - rnd(0, 10), z: rnd(6, 26),
        vx: sdx * sp * Math.cos(a) + rnd(-30, 30),
        vy: sdy * sp * 0.3 - rnd(10, 60),
        vz: rnd(80, 220), s: rnd(2, 5),
        color: ['#ffd166', '#ff9e00', '#c2542e', '#8a8f98'][(Math.random() * 4) | 0],
        life: rnd(0.5, 1.1)
      });
    }
    particles.push({ kind: 'ring', gx: x, gy, t: 0, life: plan.ringDur, r1: plan.ringR });
    state.shake = Math.max(state.shake, plan.shake);
    SFX.play(plan.boom ? 'boom' : 'splat');
  }

  // per-frame collapse advance: emissions, hazards, shake events.
  function updateCollapse(b, dt) {
    const col = b.col;
    if (!col) { b.collapsing = false; return; }
    const TL = window.UproarCollapse.TL;
    b.collapseAge += dt;
    const age = b.collapseAge;
    const em = col.em;
    const bx = isoX(b.bx + b.fw, b.by + b.fh), by = isoY(b.bx + b.fw, b.by + b.fh);
    const halfW = col.snap.width / 2;
    const fr = window.UproarCollapse.bandFrames(col.plan, age);

    // 0.00-0.10 anticipation: grit at the base + a small jolt
    if (!em.gritDone && age > 0.04) {
      em.gritDone = true;
      state.shake = Math.max(state.shake, 2);
      for (let n = 0; n < 4; n++) emitChip(b, bx + rnd(-halfW * 0.7, halfW * 0.7), by - rnd(0, 6), false);
    }
    // band crush: dust at the active crush front + a few wall chips per band
    for (const f of fr.bands) {
      if (f.srcH <= 0) continue;
      if (!em.b1[f.i] && f.u > 0.12) {
        em.b1[f.i] = true;
        const frontY = by - (f.bottomR + Math.max(1, f.topR - f.bottomR));
        for (let n = 0; n < 2; n++)
          emitDust(bx + rnd(-halfW * 0.8, halfW * 0.8), frontY + rnd(-3, 3), by, false);
      }
      if (!em.b2[f.i] && f.u > 0.55) {
        em.b2[f.i] = true;
        const frontY = by - (f.bottomR + Math.max(1, f.topR - f.bottomR));
        emitDust(bx + rnd(-halfW * 0.8, halfW * 0.8), frontY, by, false);
        for (let n = 0; n < 2; n++) emitChip(b, bx + rnd(-halfW * 0.6, halfW * 0.6), frontY, false);
      }
    }
    // ground skirt puffs around the footprint's two visible front edges
    em.skirtT -= dt;
    if (age > 0.10 && age < TL.impactEnd && em.skirtT <= 0) {
      em.skirtT = 0.09;
      const t = rnd(0.25, 0.9);
      const side = Math.random() < 0.5;
      const ex = side ? bx - b.fw * HALF_W * t : bx + b.fh * HALF_W * t;
      const ey = side ? by - b.fw * HALF_H * t : by - b.fh * HALF_H * t;
      emitDust(ex, ey - rnd(2, 8), ey, false);
    }
    // roof burial: 4-8 small roof-colored fragments detach
    if (age >= TL.burialStart && age < TL.impactEnd &&
        em.roofFrags < 6 && Math.random() < dt * 16) {
      em.roofFrags++;
      const drop = window.UproarCollapse.roofDrop(col.burialDist, age);
      emitChip(b, bx + rnd(-halfW * 0.5, halfW * 0.5), by - fr.stackH - col.capH + drop, true);
    }
    // final impact: strongest dust burst + chips + 5-7 px shake decaying ~0.2 s
    if (!em.impactDone && age >= 0.62) {
      em.impactDone = true;
      state.shake = 6;
      SFX.play('stomp');
      for (let n = 0; n < 9; n++) {
        const t = rnd(0.15, 1.0);
        const side = Math.random() < 0.5;
        const ex = side ? bx - b.fw * HALF_W * t : bx + b.fh * HALF_W * t;
        const ey = by - (side ? b.fw : b.fh) * HALF_H * t;
        emitDust(ex + rnd(-8, 8), ey - rnd(0, 10), ey, true);
      }
      for (let n = 0; n < 4; n++) emitChip(b, bx + rnd(-halfW * 0.7, halfW * 0.7), by - rnd(0, 8), false);
    }
    // crush hazard 0.18-0.70: world-space footprint intersection, once each
    if (window.UproarCollapse.crushHazardActive(age)) {
      for (const p of peds) {
        if (p.state === 'dead' || p.state === 'eaten') continue;
        if (p.i >= b.bx && p.i < b.bx + b.fw && p.j >= b.by && p.j < b.by + b.fh) squishPed(p, true);
      }
      for (const c of cars) {
        if (c.dead || c.held || c.flying) continue;
        if (c.i >= b.bx && c.i < b.bx + b.fw && c.j >= b.by && c.j < b.by + b.fh) {
          c.dead = true;
          SFX.play('splat');
          state.score += 100;
          addFloater(isoX(c.i, c.j), isoY(c.i, c.j) - 20, 'FLAT +100', '#ff9e00');
          puff(isoX(c.i, c.j), isoY(c.i, c.j), 6, '#8a8f98');
        }
      }
    }
    // monster riding: support follows the band-stack displacement; released at 0.52
    const m = monster;
    if (m.on === 'ride' && m.rideB === b) {
      if (age >= TL.burialStart) { m.rideB = null; startFall(0, 0, 0); }
      else m.z = Math.min(m.rideZ0, Math.max(fr.stackH, m.rideZ0 - fr.lost));
    }
    if (age >= TL.dustEnd) b.collapsing = false;
  }

  function destroyPolice() {
    police.dead = true;
    police.respawn = 6;
    SFX.play('splat'); SFX.play('collapse');
    state.score += 1000;
    puff(isoX(police.i, police.j), isoY(police.i, police.j) - 10, 30, '#ffb703');
    addFloater(isoX(police.i, police.j), isoY(police.i, police.j) - 40, '+1000 SIREN SOUP', '#7dff5a');
    state.shake = 10;
  }

  function interact() {
    const m = monster;
    if (m.on !== 'ground') { addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - m.z - 60, 'too high up', '#9aa0a6'); return; }
    if (m.held) {
      // start the windup->hurl animation; the car launches on the release
      // frame (updateMonster fires throwCar at TL.windup)
      if (m.throwT <= 0) {
        m.throwT = window.UproarThrowFx.TL.total;
        m.throwReleased = false;
      }
      return;
    }
    // grab nearest car
    let best = null, bd = 1.3;
    for (const c of cars) {
      if (c.held || c.flying) continue;
      const d = Math.hypot(c.i - m.i, c.j - m.j);
      if (d < bd) { bd = d; best = c; }
    }
    if (best) {
      best.held = true;
      best.driving = false; // grabbed out of traffic; it lands as a wreck when thrown
      m.held = best;
      SFX.play('grab');
      addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - 130, 'GRABBED!', '#7dff5a');
      return;
    }
    // eat nearest ped
    let bp = null, pd = 1.2;
    for (const p of peds) {
      if (p.state !== 'wander' && p.state !== 'flee') continue;
      const d = Math.hypot(p.i - m.i, p.j - m.j);
      if (d < pd) { pd = d; bp = p; }
    }
    if (bp) {
      bp.state = 'eaten';
      state.score += 300;
      m.eatT = 0.4;
      SFX.play('chomp');
      addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - 120, 'YUM +300', '#7dff5a');
      puff(isoX(bp.i, bp.j), isoY(bp.i, bp.j), 8, '#c1121f');
      return;
    }
    addFloater(isoX(m.i, m.j), isoY(m.i, m.j) - 110, 'nothing to grab/eat', '#9aa0a6');
  }

  function throwCar() {
    const m = monster;
    const c = m.held;
    if (!c) return;
    c.held = false;
    c.driving = false; // stays a thrown projectile / wreck — never resumes driving
    m.held = null;
    c.flying = true;
    SFX.play('whoosh');
    const fw = facingWorld();
    const fl = Math.hypot(fw.i, fw.j) || 1;
    c.vx = fw.i / fl * 9; c.vy = fw.j / fl * 9;   // tiles/s along facing
    c.z = 60;
    c.spinRow = iso.carRowForWorldDir(fw.i, fw.j); // tumble starts at the launch heading
    c.flyT = 0;
    c.trailT = 0;                                  // in-flight smoke trail clock
    state.shake = 4;
  }

  function updateCars(dt) {
    for (const c of cars) {
      if (c.flying) {
        c.i += c.vx * dt; c.j += c.vy * dt;
        c.z -= 140 * dt;
        c.flyT += dt;               // drives the in-flight tumble (drawCarSprite)
        // in-flight trail: a small smoke puff at the tail every 50 ms so the
        // arc reads (plain capped soft particles — no new particle class)
        c.trailT -= dt;
        if (c.trailT <= 0) {
          c.trailT = 0.05;
          puff(isoX(c.i, c.j), isoY(c.i, c.j) - c.z, 1, '#9aa0a6');
        }
        // building hit: contact whenever the car is inside the footprint and
        // below the target's roofline (thrownCarHits — point-blank throws
        // connect immediately instead of sailing over tall facades)
        const b = buildingAt(Math.floor(c.i), Math.floor(c.j));
        if (b && !b.dead && iso.thrownCarHits(c.z, b)) {
          // the car damages the story its flight height actually intersects
          const impactZ = Math.max(20, c.z);       // flight height at contact
          damageBuilding(b, 130, isoX(c.i, c.j), isoY(c.i, c.j) - impactZ, c.z);
          c.flying = false; c.z = 0;
          c.vert = Math.abs(c.vy) > Math.abs(c.vx); // wreck lies along its final heading
          c.wreckVx = c.vx; c.wreckVy = c.vy;
          state.shake = 8;
          addFloater(isoX(c.i, c.j), isoY(c.i, c.j) - 40, 'CRUNCH!', '#ff5f5f');
          impactExplosion(isoX(c.i, c.j), isoY(c.i, c.j) - impactZ,
            isoY(c.i, c.j), 1, c.vx, c.vy);
        }
        if (c.z <= 0) {
          c.z = 0; c.flying = false;
          c.vert = Math.abs(c.vy) > Math.abs(c.vx); // wreck lies along its final heading
          c.wreckVx = c.vx; c.wreckVy = c.vy;
          for (const p of peds) {
            if (p.state !== 'dead' && p.state !== 'eaten' && Math.hypot(p.i - c.i, p.j - c.j) < 0.5) squishPed(p, true);
          }
          puff(isoX(c.i, c.j), isoY(c.i, c.j), 12, '#8a8f98');
          // ground/ped landing: small impact puff + small ring (throwfx scale)
          impactExplosion(isoX(c.i, c.j), isoY(c.i, c.j) - 8, isoY(c.i, c.j), 0.45, c.vx, c.vy);
          state.shake = 5;
        }
        c.i = Math.max(0.2, Math.min(GRID_W - 0.2, c.i));
        c.j = Math.max(0.2, Math.min(GRID_H - 0.2, c.j));
      } else if (c.driving && !c.held) {
        // turn crossfade bookkeeping (drawCarSprite fades the previous heading)
        if (c.pdi === undefined) { c.pdi = c.di; c.pdj = c.dj; }
        if (c.di !== c.pdi || c.dj !== c.pdj) { c.pdi = c.di; c.pdj = c.dj; c.turnT = 0.16; }
        if (c.turnT > 0) c.turnT -= dt;
        // ambient traffic: drive tile-to-tile along the road grid
        const dm = Math.hypot(monster.i - c.i, monster.j - c.j);
        // GROM nearby: flee (speed up) and honk
        if (dm < 2.6) {
          c.fleeT = Math.max(c.fleeT, 1.2);
          if (c.honkT <= 0) {
            c.honkT = 2.5;
            SFX.play('honk');
            addFloater(isoX(c.i, c.j), isoY(c.i, c.j) - 30, 'HONK!', '#ffd166');
          }
        }
        // GROM body-blocks the car: stop, panic, then U-turn/flee
        if (dm < 0.85 && c.panicT <= 0 && monster.z < 60) {
          c.panicT = 1.0;
          SFX.play('honk');
          addFloater(isoX(c.i, c.j), isoY(c.i, c.j) - 40, 'SCREECH!', '#ff9e00');
        }
        c.honkT -= dt; c.fleeT -= dt;
        if (c.panicT > 0) {
          c.panicT -= dt;
          if (c.panicT <= 0) {
            // U-turn if the road behind is clear, otherwise any road option
            const ri = -c.di, rj = -c.dj;
            const bi = c.ti + ri * 2, bj = c.tj + rj * 2; // one tile back from the current target
            if (bi >= 0 && bj >= 0 && bi < GRID_W && bj < GRID_H && isRoad(bi, bj)) {
              c.di = ri; c.dj = rj; c.ti = bi; c.tj = bj;
            } else trafficPickNext(c);
            c.fleeT = 2.5;
          }
          continue;
        }
        const sp = c.fleeT > 0 ? TRAFFIC_FLEE_SPEED : TRAFFIC_SPEED;
        const tx = c.ti + 0.5 + c.dj * 0.18;   // right-hand lane offset
        const ty = c.tj + 0.5 - c.di * 0.18;
        const dx = tx - c.i, dy = ty - c.j, dist = Math.hypot(dx, dy);
        const step = sp * dt;
        if (dist <= step || dist < 0.001) {
          c.i = tx; c.j = ty;
          c.vert = Math.abs(c.dj) > Math.abs(c.di); // keep draw orientation in sync
          trafficPickNext(c);
        } else {
          c.i += dx / dist * step; c.j += dy / dist * step;
        }
      }
    }
    // despawn edge cars (never while held/flying) and keep the fleet at target
    if (cars.some(c => c.despawn)) {
      const heldRef = monster.held;
      cars = cars.filter(c => !(c.despawn && !c.held && !c.flying && c !== heldRef));
      for (const c of cars) c.despawn = false;
    }
    trafficSpawnCd -= dt;
    if (trafficSpawnCd <= 0) {
      const driving = cars.reduce((n, c) => n + (c.driving ? 1 : 0), 0);
      if (driving < TRAFFIC_TARGET && cars.length < TRAFFIC_GARAGE_CAP) {
        trafficSpawnCd = spawnTrafficCar() ? 0.8 : 0.4;
      } else if (cars.length >= TRAFFIC_GARAGE_CAP) {
        // garage full: recycle the traffic wreck farthest from GROM (bounded array)
        let far = null, fd = -1;
        for (const c of cars) {
          if (!c.traffic || c.driving || c.held || c.flying || c === monster.held) continue;
          const d = Math.hypot(c.i - monster.i, c.j - monster.j);
          if (d > fd) { fd = d; far = c; }
        }
        if (far) cars.splice(cars.indexOf(far), 1);
        trafficSpawnCd = 1.0;
      } else trafficSpawnCd = 1.0;
    }
  }

  function updatePolice(dt) {
    const p = police;
    if (!p) return;
    if (p.dead) {
      p.respawn -= dt;
      if (p.respawn <= 0) { p.dead = false; p.i = 3.5; p.j = (Math.random() * GRID_H) | 0; } // respawn ON the i=3 road column
      return;
    }
    const distMon = Math.hypot(monster.i - p.i, monster.j - p.j);
    const speed = distMon < 2.2 ? 70 : 160;
    // The cruiser drives the WORLD AXES (the iso road strips), not the 8-way
    // screen DIRS: a screen-cardinal step is a world DIAGONAL, which used to
    // make the car cut across the road grid ~81° off the strip it was on
    // (measured). One tile along an axis covers hypot(64,32) ≈ 71.55 screen
    // px, so this keeps the old on-screen pace (160/70 px/s).
    const spw = speed / Math.hypot(64, 32);
    if (p.di === undefined) { p.di = 0; p.dj = 1; }
    // turn crossfade bookkeeping (drawCarSprite fades the previous heading)
    if (p.pdi === undefined) { p.pdi = p.di; p.pdj = p.dj; }
    if (p.di !== p.pdi || p.dj !== p.pdj) { p.pdi = p.di; p.pdj = p.dj; p.turnT = 0.16; }
    if (p.turnT > 0) p.turnT -= dt;
    const nni = p.i + p.di * spw * dt, nnj = p.j + p.dj * spw * dt;
    // clamp to grid bounds so the police never wanders off the map
    const ni = Math.max(0.2, Math.min(GRID_W - 0.2, nni));
    const nj = Math.max(0.2, Math.min(GRID_H - 0.2, nnj));
    const blocked = ni !== nni || nj !== nnj;
    const onRoad = isRoad(Math.floor(ni), Math.floor(nj));
    if (onRoad && !blocked) { p.i = ni; p.j = nj; }
    else {
      // strip end / map edge: pick a new world-axis direction that stays on road
      const cands = [];
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ci = Math.floor(p.i + di), cj = Math.floor(p.j + dj);
        if (ci >= 0 && ci < GRID_W && cj >= 0 && cj < GRID_H && isRoad(ci, cj)) cands.push([di, dj]);
      }
      if (cands.length) {
        const pick = cands[(Math.random() * cands.length) | 0];
        p.di = pick[0]; p.dj = pick[1];
      } else {
        // off the road grid: drive on until a strip is reached
        p.i = ni; p.j = nj;
      }
    }
    // wander: sometimes turn at intersections (where both strip families cross)
    const ti = Math.floor(p.i), tj = Math.floor(p.j);
    if (ti % 4 === 3 && tj % 4 === 3 && Math.random() < 2.5 * dt) {
      const perps = [[-p.dj, p.di], [p.dj, -p.di]];
      const pick = perps[(Math.random() * 2) | 0];
      p.di = pick[0]; p.dj = pick[1];
    }
    // siren damages the monster when very close (not while elevated)
    if (distMon < 1.6 && monster.z < 40) {
      police.sfxT = (police.sfxT || 0) + dt;
      if (police.sfxT > 1.8) { police.sfxT = 0; SFX.play('siren'); }
      state.health -= (10 + 25 * (state.pressure || 0)) * dt;
      if (state.health <= 0 && state.mode === 'play') gameOver();
    }
  }

  function updatePeds(dt) {
    for (const p of peds) {
      if (p.state === 'eaten') continue;
      if (p.state === 'dead') { p.deadT += dt; continue; }
      const dm = Math.hypot(monster.i - p.i, monster.j - p.j);
      if (dm < 3.0) p.state = 'flee'; else if (p.state === 'flee' && dm > 5) p.state = 'wander';
      let sp = p.speed;
      if (p.state === 'flee') {
        const fl = dm || 1;
        p.dir = dirFromVec((p.i - monster.i) / fl, (p.j - monster.j) / fl);
        sp = 1.6;
      } else if (Math.random() < 0.01) {
        p.dir = (Math.random() * 8) | 0;
      }
      const d = DIRS[p.dir];
      const w = worldStep(d[0], d[1], sp * 100, dt);
      const ni = p.i + w.wi, nj = p.j + w.wj;

      if (!collideWorld(ni, nj)) { p.i = ni; p.j = nj; } else p.dir = (Math.random() * 8) | 0;
      p.animT += dt * (p.state === 'flee' ? 11 : 6);
    }
  }

  function squishPed(p, byAttack) {
    p.state = 'dead';
    p.deadT = 0;
    SFX.play('splat');
    state.score += byAttack ? 150 : 100;
    puff(isoX(p.i, p.j), isoY(p.i, p.j), 10, '#c1121f');
    addFloater(isoX(p.i, p.j), isoY(p.i, p.j) - 30, byAttack ? 'BONK +150' : 'SQUISH +100', '#ff9e00');
  }

  function gameOver() {
    SFX.play('lose'); SFX.music(false);
    state.mode = 'over';
    overlayText.dataset.help = overlayText.textContent;
    overlayText.textContent = 'THE S.W.A.T. DRAGGED YOU DOWN.\n\nFINAL SCORE: ' + state.score + '\nDESTRUCTION: ' + destructionPct() + '%';
    goText.textContent = '— PRESS R TO RAMPAGE AGAIN —';
    overlay.classList.remove('hidden');
  }
  function blockCleared(timeUp) {
    state.block++;
    state.killedBlock = 0;
    state.banked = state.score;
    SFX.play('win');
    state.mode = 'cleared';
    const best = Math.max(state.best, state.score);
    localStorage.setItem('urBest', String(best));
    state.best = best;
    overlayText.dataset.help = overlayText.textContent;
    overlayText.textContent = 'BLOCK ' + (state.block - 1) + (timeUp ? ' — TIME UP' : ' — QUOTA CRUSHED') +
      '\n\nSCORE: ' + state.score + '   BEST: ' + best +
      '\n\nENTER — NEXT BLOCK (' + state.quota + ' more, pressure keeps rising)' +
      '\nSPACE — STAY 60s FOR A 2x DESTRUCTION BONUS';
    goText.textContent = '— ENTER OR SPACE —';
    overlay.classList.remove('hidden');
    SFX.music(false);
  }
  function nextBlock(stay) {
    if (stay) {
      state.blockT = 60;
      state.blockDur = 60;
      state.quota = Math.ceil(state.quota * 1.4);
      state.bonus = 2;
      addFloater(isoX(monster.i, monster.j), isoY(monster.i, monster.j) - 120, '2x BONUS MODE — GOOD LUCK', '#ff9e00');
    } else {
      state.blockT = 90;
      state.blockDur = 90;
      state.quota = Math.max(4, Math.round(state.quota * 1.25));
      state.bonus = 1;
    }
    SFX.music(true);
    state.mode = 'play';
    overlay.classList.add('hidden');
  }
  function checkWin() {
    if (destructionPct() >= 60 && state.mode === 'play') {
      SFX.play('win'); SFX.music(false);
      state.mode = 'won';
      overlayText.dataset.help = overlayText.textContent;
      overlayText.textContent = 'CITY LEVELED! THE UPROAR IS COMPLETE.\n\nSCORE: ' + state.score + '\nDESTRUCTION: ' + destructionPct() + '%';
      goText.textContent = '— PRESS R TO RAMPAGE AGAIN —';
      overlay.classList.remove('hidden');
    }
  }
  function destructionPct() {
    let dead = 0;
    for (const b of buildings) if (b.dead) dead++;
    return Math.round(100 * dead / Math.max(1, buildings.length));
  }

  // ---------- particles ----------
  function debris(x, y, color) {
    particles.push({ x, y, z: rnd(20, 70), vx: rnd(-80, 80), vy: rnd(-50, 10), vz: rnd(80, 260),
      s: rnd(3, 7), color, life: rnd(0.8, 1.6) });
  }
  function puff(x, y, n, color) {
    for (let i = 0; i < n; i++) {
      particles.push({ x: x + rnd(-10, 10), y: y + rnd(-6, 6), z: rnd(5, 30), vx: rnd(-50, 50), vy: rnd(-40, 8),
        vz: rnd(30, 120), s: rnd(4, 9), color, life: rnd(0.4, 0.9), soft: true });
    }
  }
  function addFloater(x, y, txt, color) {
    window.UproarFloaters.add(floaters, { x, y, txt, color, life: 1.4 });
  }
  function updateParticles(dt) {
    for (const p of particles) {
      if (p.kind === 'flash') { p.life -= dt; continue; }   // static 2-frame flash
      if (p.kind === 'ring') { p.t += dt; p.life -= dt; continue; } // expanding shockwave
      if (p.kind === 'dust') {
        // collapse dust: lateral drift + apparent rise, no ballistic z
        p.t += dt;
        p.life -= dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      } else if (p.kind === 'chip') {
        // ballistic debris chip: iso ground plane + separate elevation,
        // one weak bounce, then it settles on the ground
        p.life -= dt;
        if (!p.grounded) {
          p.gx += p.vx * dt; p.gy += p.vy * dt;
          p.vz -= p.g * dt;
          p.z += p.vz * dt;
          if (p.z <= 0) {
            p.z = 0;
            if (!p.bounced) { p.bounced = true; p.vz *= -0.3; p.vx *= 0.6; p.vy *= 0.6; }
            else { p.vz = 0; p.vx = 0; p.vy = 0; p.grounded = true; p.life = Math.min(p.life, 0.5); }
          }
        }
      } else {
        p.life -= dt;
        p.x += p.vx * dt; p.y += p.vy * dt;
        p.vz -= 500 * dt; p.z += p.vz * dt;
        if (p.z < 0) { p.z = 0; p.vz *= -0.4; p.vx *= 0.6; }
      }
    }
    particles = particles.filter((p) => {
      if (p.life > 0) return true;
      if (p.kind === 'dust') dustLive = Math.max(0, dustLive - 1);
      else if (p.kind === 'chip') fragLive = Math.max(0, fragLive - 1);
      return false;
    });
    for (const f of floaters) { f.life -= dt; f.y -= 34 * dt; }
    floaters = floaters.filter((f) => f.life > 0);
  }

  // ---------- rendering ----------
  function drawTile(t) {
    const sx = isoX(t.i, t.j) - cam.x, sy = isoY(t.i, t.j) - cam.y;
    if (sx < -TILE_W * 2 || sx > canvas.width + TILE_W * 2 || sy < -TILE_H * 2 || sy > canvas.height + TILE_H * 2) return;
    ctx.drawImage(t.img, sx - HALF_W, sy - 32);
  }

  // ---------- articulated climb composite (bones on the wall) ----------
  // The rig parts (assets/monsters/parts/) are SIDE-VIEW art; grom_back is a
  // purpose-made BACK view. A true articulated back view is impossible without
  // new art, so the climb pose composites the articulated limbs OVER the
  // back-view body: arm/leg/tail parts are pivoted at the back sprite's
  // shoulder/hip/tail anchors (mirror for viewer-right limbs) and rotated by
  // the forge 'climb' clip (tools/rigforge/character/grom/build/climb_clip.json)
  // — alternating arm-over-head reaches, opposing leg pumps, tail sway.
  // Anchors are grom_back sprite pixels (256-canvas; drawn at (-120,-226)).
  const CLIMB_BONES_ANCHORS = {
    shoulderL: [60, 124], shoulderR: [180, 124],
    hipL: [99, 196], hipR: [163, 196], tail: [120, 224]
  };
  function sampleGromTrack(anim, boneName, frame) {
    const track = anim && anim.bones && anim.bones[boneName];
    if (!track || !track.length) return { rot: 0, x: 0, y: 0 };
    let before = track[0], after = track[track.length - 1];
    for (const k of track) {
      if (k.frame <= frame) before = k;
      if (k.frame > frame) { after = k; break; }
    }
    const span = (after.frame - before.frame) || 1;
    const t = Math.max(0, Math.min(1, (frame - before.frame) / span));
    return { rot: before.rot + (after.rot - before.rot) * t,
             x: before.x + (after.x - before.x) * t,
             y: before.y + (after.y - before.y) * t };
  }
  // draw one rig part over/behind the back-view body; gsBack = 205/256 scale,
  // k = part-canvas scale (205/320). rot 0 = limb hanging at rest.
  function drawGromClimbPart(img, piv, anchor, rot, mirror, gsBack, k) {
    if (!img || !img.width) return;
    ctx.save();
    ctx.translate((anchor[0] - 120) * gsBack, (anchor[1] - 226) * gsBack);
    if (mirror) ctx.scale(-1, 1);
    ctx.rotate(rot);
    ctx.drawImage(img, -piv[0] * k, -piv[1] * k, 320 * k, 320 * k);
    ctx.restore();
  }
  // composite the articulated climb pose around the back-view body;
  // layer 'tail' draws behind the body, layer 'limbs' (arms/legs) over it
  function drawClimbBones(m, phase, layer) {
    const clip = GMROM_CLIPS.climb;
    const anim = clip && clip.animations && clip.animations.climb;
    const armF = AssetLib.images['grom_part_arm_front'];
    const legF = AssetLib.images['grom_part_leg_front'];
    const tailP = AssetLib.images['grom_part_tail'];
    if (!anim || !armF || !legF || !tailP) return;
    const gsBack = 205 / 256, k = 205 / 320;
    const end = anim.end || 24;
    // reach phase: same cadence as the approved sway cycle (m.animT * 1.5)
    const frame = m.on === 'topout' ? end * 0.25
      : (m.animT * 1.5 / (Math.PI * 2)) * end;
    const f = ((frame % end) + end) % end;
    const attacking = m.on === 'climb' && m.attack;
    // top-out press: the reach cycle eases down as the crouch absorbs the hoist
    const ease = m.on === 'topout' ? 1 - 0.85 * phase : 1;
    let armL = sampleGromTrack(anim, 'Arm L', f).rot;
    let armR = sampleGromTrack(anim, 'Arm R', f).rot;
    let legL = sampleGromTrack(anim, 'Leg L1', f).rot;
    let legR = sampleGromTrack(anim, 'Leg R1', f).rot;
    let tailS = sampleGromTrack(anim, 'Tail 1', f).rot;
    if (attacking) { armL = 0.25; armR = 0.25; legL = 0; legR = 0; tailS = 0; }
    else {
      armL *= ease; armR *= ease; legL *= ease; legR *= ease;
      if (m.on === 'topout') { armL += 0.15 * phase; armR += 0.15 * phase; }
    }
    const A = CLIMB_BONES_ANCHORS, piv = { arm: [130, 165], leg: [160, 238], tail: [214, 224] };
    if (layer === 'tail') {
      // tail hangs down the facade BEHIND the back-view body, swaying
      drawGromClimbPart(tailP, piv.tail, A.tail, Math.PI + tailS * ease, false, gsBack, k);
      return;
    }
    if (layer !== 'limbs') return;
    // arms and legs over the body — mirrored for the viewer-right pair
    drawGromClimbPart(armF, piv.arm, A.shoulderL, armL, false, gsBack, k);
    drawGromClimbPart(armF, piv.arm, A.shoulderR, armR, true, gsBack, k);
    drawGromClimbPart(legF, piv.leg, A.hipL, legL, false, gsBack, k);
    drawGromClimbPart(legF, piv.leg, A.hipR, legR, true, gsBack, k);
  }

  // Highest roof strictly below a falling GROM whose footprint contains him.
  // That roof plane takes his shadow (and raises his painter depth so the
  // shadow renders above the building sprite, not under it). Honors the
  // origin-roof guard from the landing check: while he is still over the
  // roof he jumped from, the shadow goes to the ground, matching where a
  // re-landing would be refused.
  function roofUnderMonster(m) {
    if (m.on !== 'fall') return null;
    let best = null;
    for (const b of buildings) {
      if (b.dead) continue;
      if (m.fallFromB && b === m.fallFromB && !m.leftFallOrigin) continue;
      if (b.roofH >= m.z) continue;                 // roof above him can't catch the shadow
      if (m.i < b.bx - 0.45 || m.i > b.bx + b.fw + 0.45 ||
          m.j < b.by - 0.45 || m.j > b.by + b.fh + 0.45) continue;
      if (!best || b.roofH > best.roofH) best = b;
    }
    return best;
  }

  function drawMonster(withShadow) {
    const m = monster;
    const sx = isoX(m.i, m.j) - cam.x, sy = isoY(m.i, m.j) - cam.y;
    const bounce = m.moving ? Math.abs(Math.sin(m.animT)) * 5 : 0;
    const flip = m.dir >= 2 && m.dir <= 3 ? 1 : -1; // gator sprite faces LEFT natively
    ctx.save();
    ctx.translate(sx, sy);
    // Shadow sits on the surface GROM is above/standing on: the roof plane
    // for roof/topout/ride and falls over roofs, the ground while climbing
    // (or falling over open ground) — shrinking/softening with his height
    // ABOVE that surface (see UproarIso.shadowShape). Drawn here, just
    // before his body, his painter depth already sorts above his building
    // in the elevated states, so it lands on the roof surface, not the
    // ground far below. withShadow===false (ghost silhouette redraw when he
    // is occluded behind a facade) skips it so the shadow never bleeds
    // through the building that hides him.
    const shB = (m.on === 'roof' || m.on === 'topout') && m.b ? m.b
      : roofUnderMonster(m);
    let shLift = 0, shH = m.z;            // default: ground plane, height = z
    if (m.on === 'ride') {
      shLift = m.z; shH = 0;              // collapse rider: shadow rides the sinking stack with him
    } else if (shB) {
      const shImg = AssetLib.images[iso.buildingImageKey(shB)];
      if (shImg) {
        shLift = sy - (iso.roofSurfaceY(shB, isoY(m.i, m.j), shImg) - cam.y);
        shH = Math.max(0, m.z - shB.roofH);  // 0 while standing on the roof
      }
    }
    if (withShadow !== false) {
      const sh = iso.shadowShape(shH);
      if (sh.a > 0.01) {
        ctx.fillStyle = 'rgba(0,0,0,' + sh.a.toFixed(3) + ')';
        ctx.beginPath();
        ctx.ellipse(0, -shLift, sh.rx, sh.ry, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    let lift = m.z;
    if ((m.on === 'roof' || m.on === 'ride') && m.b) {
      const roofImg = AssetLib.images[iso.buildingImageKey(m.b)];
      if (roofImg) {
        const roofY = iso.roofSurfaceY(m.b, isoY(m.i, m.j), roofImg) - cam.y;
        lift = sy - roofY;
      }
      if (m.on === 'ride') lift = m.z;   // collapsing stack has no live roof plane
    }
    ctx.translate(0, -lift); // body planted on ground, facade, or roof plane
    const bob = -bounce;
    const swing = Math.sin(m.animT) * 8;
    ctx.scale(flip, 1);
    const legSw = m.moving ? swing : 0;
    // throw windup/hurl (js/throwfx.js): anticipation lean back, then the
    // forward swing — same transform feeds the whole-sprite fallback too
    if (m.throwT > 0) {
      const tp = window.UproarThrowFx.throwPose(window.UproarThrowFx.TL.total - m.throwT);
      ctx.rotate(tp.lean);
      ctx.translate(-tp.carBack * 0.6, tp.carDrop * 0.4);
    }
    // gator body sprite (side profile, feet at y=0); pose anims if available
    const poseFor = (m.state === 'climb') ? 'climb'
      : (m.punchT > 0.15) ? 'punch'
      : (m.kickT > 0.35) ? 'kick'
      : m.moving ? (Math.floor(m.animT / 0.16) % 2 === 0 ? 'walk1' : 'walk2')
      : 'idle';
    let gi = AssetLib.images['grom_' + poseFor] || AssetLib.images['grom'];
    const clipName = m.attack ? m.attack.kind : (m.state === 'climb') ? 'idle' : m.moving ? 'walk' : 'idle';
    const gromAnim = GMROM_CLIPS[clipName];
    const partsReady = GROM_PARTS.every(p => {
      const img = AssetLib.images['grom_part_' + p.name];
      return img && img.width === 320 && img.height === 320;
    });
    const climbBack = AssetLib.images['grom_back'];
    if ((m.on === 'climb' || m.on === 'topout') && climbBack && climbBack.width > 0) {
      // Purpose-made back view: GROM's chest faces the wall (back to the
      // camera) while climbing, hoisting over the roof lip, AND attacking
      // the facade. Wall attacks render as a lunge INTO the wall from the
      // back view — the articulated side-view rig would snap him around to
      // face the camera mid-climb, breaking the chest-to-wall read.
      const GH = 205, gs = GH / climbBack.height;
      let crouch = 0; // top-out crouch phase, feeds the articulated press pose
      if (m.on === 'climb') {
        if (m.attack) {
          // wall-smash lunge: ramp up to the contact frame, recoil after
          const cf = m.attack.contact / m.attack.duration;
          const u = Math.min(1, m.attack.t / m.attack.duration);
          const p = u < cf ? u / cf : Math.max(0, 1 - (u - cf) / (1 - cf));
          const mag = (m.attack.kind === 'kick' ? 16 : 10) * p;
          const d = DIRS[m.dir] || [0, 1];   // facing points at the facade
          ctx.translate(d[0] * mag * flip, d[1] * mag * 0.55);
          ctx.rotate(p * 0.06 * flip);
        } else {
          // reach-cycle sway + whole-body bob synced to the arm alternation
          ctx.rotate(Math.sin(m.animT * 1.5) * 0.045);
          ctx.translate(0, -Math.abs(Math.sin(m.animT * 1.5)) * 8 * gs);
        }
      } else {
        // top-out: crouch dip through the hoist, easing back to standing
        const tt = Math.min(1, (m.toT || 0) / (m.toDur || 0.42));
        crouch = tt < 0.55 ? Math.sin(tt / 0.55 * Math.PI / 2)
          : Math.cos((tt - 0.55) / 0.45 * Math.PI / 2);
        ctx.translate(0, crouch * 6);
      }
      // articulated limbs (bones on the wall): tail behind the back-view
      // body, arms/legs composited over it — see drawClimbBones.
      if (GROM_CLIMB_BONES) drawClimbBones(m, crouch, 'tail');
      ctx.drawImage(climbBack, -120 * gs, -226 * gs + bob * 0.25,
        climbBack.width * gs, GH);
      if (GROM_CLIMB_BONES) drawClimbBones(m, crouch, 'limbs');
    } else if (gromAnim && partsReady) {
      // Local attack clocks always begin at anticipation; damage is emitted by
      // updateAttack on the matching extension/contact frame.
      const GH = 205, gs = GH / 320;
      const end = gromAnim.animations[clipName].end;
      const gf = m.attack ? Math.min(end - 1, Math.floor(m.attack.t * 24))
        : Math.floor((state.time * 24) % end);
      const boneFor = p => p.bone;
      const entryFor = p => {
        const track = gromAnim.animations[clipName].bones[boneFor(p)] || [];
        const sampled = track.find(e => e.frame === gf) || track[Math.round(gf / 2)];
        const base = sampled || track[0] || { rot: 0, x: 0, y: 0 };
        if (m.on === 'climb' && !m.attack) {
          // Real climb cycle: alternating overhead arm reaches (one hand up
          // while the other pulls down), opposing leg pumps, tail sway. The
          // phase is m.animT, which only advances while actually climbing.
          const swing = Math.sin(m.animT * 1.5);
          const climbRot = {
            arm_front: Math.PI + 0.6 * swing, arm_back: Math.PI - 0.6 * swing,
            leg_front: -0.45 * swing, leg_back: 0.45 * swing,
            torso: 0.05 * swing,
            tail: 0.18 * Math.sin(m.animT * 0.7),
            head_jaw: 0.08 * Math.sin(m.animT * 1.5 + 1),
          }[p.name] || 0;
          return { rot: base.rot + climbRot, x: base.x, y: base.y };
        }
        if (m.on === 'topout' && !m.attack) {
          // Top-out landing: crouch absorbs the hoist (legs bend — with the
          // sole anchor that sinks the body), arms press down on the roof
          // lip, then everything eases back to the standing pose.
          const t = Math.min(1, (m.toT || 0) / (m.toDur || 0.42));
          const crouch = t < 0.55 ? Math.sin(t / 0.55 * Math.PI / 2)
            : Math.cos((t - 0.55) / 0.45 * Math.PI / 2);
          const climbRot = {
            arm_front: 0.55 * crouch, arm_back: -0.55 * crouch,
            leg_front: -0.6 * crouch, leg_back: 0.6 * crouch,
            tail: 0.2 * crouch,
          }[p.name] || 0;
          return { rot: base.rot + climbRot, x: base.x, y: base.y };
        }
        if (m.throwT > 0) {
          // throw windup->hurl arm swing layered onto the idle/walk clip
          // (ground only — throwfx pose math, no new art)
          const tp = window.UproarThrowFx.throwPose(window.UproarThrowFx.TL.total - m.throwT);
          const throwRot = {
            arm_front: tp.armFront, arm_back: tp.armBack,
            torso: tp.lean * 0.4, tail: -tp.lean * 0.8
          }[p.name] || 0;
          return { rot: base.rot + throwRot, x: base.x, y: base.y };
        }
        return base;
      };
      // Anchor the painted soles, not the transparent bottom of the 320px
      // canvas. The lowest rotated sole is planted on the ground each frame.
      let soleY = 0;
      for (const p of GROM_PARTS) {
        if (p.name !== 'leg_front' && p.name !== 'leg_back') continue;
        const e = entryFor(p), sole = p.name === 'leg_front' ? [154, 272] : [225, 277];
        const dx = sole[0] - p.pivot[0], dy = sole[1] - p.pivot[1];
        soleY = Math.max(soleY, p.pivot[1] + dx * Math.sin(e.rot) + dy * Math.cos(e.rot) + e.y);
      }
      // The painted-sole anchor owns vertical placement; idle breathing moves
      // bones inside the clip, never the gameplay root.
      ctx.translate(-160 * gs, -soleY * gs);
      if (m.on === 'climb' && !m.attack) {
        // whole-body bob synced to the reach cycle (~5 screen px)
        ctx.translate(0, -Math.abs(Math.sin(m.animT * 1.5)) * 8 * gs);
      }
      for (const p of GROM_PARTS) {
        const img = AssetLib.images['grom_part_' + p.name];
        ctx.save();
        if (p.bone) {
          const entry = entryFor(p);
          ctx.translate(p.pivot[0] * gs + entry.x * gs, p.pivot[1] * gs + entry.y * gs);
          ctx.rotate(entry.rot);
          ctx.translate(-p.pivot[0] * gs, -p.pivot[1] * gs);
        }
        ctx.drawImage(img, 0, 0, 320 * gs, 320 * gs);
        ctx.restore();
      }
    } else if (m.on === 'climb' && climbBack && climbBack.width > 0) {
      // Fallback only: purpose-made back view when the rig/parts are missing.
      const GH = 205, gs = GH / climbBack.height;
      ctx.rotate(Math.sin(m.animT * 1.5) * 0.045);
      ctx.drawImage(climbBack, -120 * gs, -226 * gs + bob * 0.25,
        climbBack.width * gs, GH);
    } else if (gi) {
      const GH = 205, gs = GH / gi.height;
      ctx.drawImage(gi, -gi.width * gs / 2, -gi.height * (277 / 320) * gs + bob * 0.4, gi.width * gs, GH);
    }
    // pose frame already conveys punch/kick/climb (no rect overlays needed)
    ctx.restore();
    // held car rides at GROM's grip: claw height, slightly in front of his
    // facing (drawn outside the flip transform so it never mirrors)
    if (m.held) {
      const d = DIRS[m.dir] || [0, -1];
      // during the windup the car hauls back with GROM's arm (throwfx pose)
      let ox = 0, oy = 0;
      if (m.throwT > 0) {
        const tp = window.UproarThrowFx.throwPose(window.UproarThrowFx.TL.total - m.throwT);
        ox = -d[0] * tp.carBack; oy = tp.carDrop;
      }
      drawCarSprite(m.held,
        sx + d[0] * 34 + ox,
        sy - m.z - 148 + d[1] * 17 + Math.abs(Math.sin(m.animT)) * 4 + oy, 0);
    }
  }


  // Blit one car sprite (body + police lights overlay) at a sheet row / cache
  // heading. f = raw-sheet row; rdi/rdj = world heading for the rotated cache
  // (UproarCarArt.get recomputes the residual from the actual vector, so a
  // non-axis heading yields null -> exact raw row). alpha < 1 for turn fades.
  function blitCarSprite(c, sx, sy, zoff, f, rdi, rdj, alpha) {
    const cell = c.info.cell;
    const img = c.dead ? null : c.img;
    if (!img) return;
    const rot = window.UproarCarArt
      ? window.UproarCarArt.get(c.name, rdi, rdj) : null;
    const s = CAR_SCALE;
    const a = (alpha === undefined || alpha > 1) ? 1 : alpha;
    ctx.save();
    ctx.translate(sx, sy - zoff);
    if (rot) {
      // rotated cache: sprite centered in a padded square, drawn at the same
      // on-screen scale as the raw cell (cell*s on-screen px per cell unit)
      if (a < 1) ctx.globalAlpha = a;
      ctx.drawImage(rot.canvas, -rot.out * s / 2, -rot.out * s / 2, rot.out * s, rot.out * s);
    } else {
      const fr = ((f % 16) + 16) % 16;
      if (a < 1) ctx.globalAlpha = a;
      ctx.drawImage(img, 0, fr * cell, cell, cell, -cell * s / 2, -cell * s / 2, cell * s, cell * s);
    }
    if (c === police && !police.dead) {
      const li = police.lightsImg;
      const lrot = rot ? window.UproarCarArt.get('PixelWheels_PoliceCar_Lights', rdi, rdj) : null;
      const blink = Math.floor(state.time * 6) % 2 ? 0.9 : 0.2;
      ctx.globalAlpha = blink * a;
      if (li && lrot) {
        ctx.drawImage(lrot.canvas, -lrot.out * s / 2, -lrot.out * s / 2, lrot.out * s, lrot.out * s);
      } else if (li) {
        const fr = ((f % 16) + 16) % 16;
        ctx.drawImage(li, 0, fr * cell, cell, cell, -cell * s / 2, -cell * s / 2, cell * s, cell * s);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawCarSprite(c, sx, sy, zoff) {
    let frame;               // sheet row = travel heading (see carRowForWorldDir)
    let rdi = 0, rdj = 0;    // world heading for the road-aligned cache lookup
    if (c.driving) {
      // driving cars pick the exact 16-direction row for their travel axis
      frame = iso.carRowForWorldDir(c.di, c.dj);
      if (!c.held && !c.flying) { rdi = Math.sign(c.di); rdj = Math.sign(c.dj); }
    } else if (c === police && police.di !== undefined) {
      // police drives the WORLD AXES along the road strips like traffic: same
      // road-aligned row + rotated cache (residual 4.065° baked in carart.js)
      frame = iso.carRowForWorldDir(police.di, police.dj);
      rdi = police.di; rdj = police.dj;
    } else if (c.held) {
      // held car points where the throw will go: GROM's facing world direction.
      // DIRS facings land on exact 22.5° rows (raw sheet); get() only engages
      // the rotated cache for an exact world-axis facing, so the raw vector is
      // passed and the cache decision is made from the true residual.
      const fw = facingWorld();
      frame = iso.carRowForWorldDir(fw.i, fw.j);
      rdi = fw.i; rdj = fw.j;
    } else if (c.flying) {
      // thrown car tumbles forward through the 16 rows from its launch heading
      // (raw sheet — rows change every frame, the cache is per-heading)
      frame = (c.spinRow !== undefined ? c.spinRow : 4) + Math.floor((c.flyT || 0) * 9);
    } else {
      // parked cars align with the road strip they sit on; a landed wreck
      // keeps its FINAL THROW HEADING instead (axis headings hit the rotated
      // cache, diagonal headings an exact raw row)
      if (c.wreckVx !== undefined) {
        frame = iso.carRowForWorldDir(c.wreckVx, c.wreckVy);
        rdi = c.wreckVx; rdj = c.wreckVy;
      } else {
        frame = c.vert ? 11 : 5;
        if (c.vert) { rdi = 0; rdj = 1; } else { rdi = 1; rdj = 0; }
      }
    }
    // intersection/turn: brief crossfade from the previous cached heading so
    // the 90° row snap reads as a turn (cheap: one extra cached drawImage)
    const turning = !c.held && !c.flying && (c.turnT || 0) > 0 &&
      c.pdi !== undefined && (c.pdi !== rdi || c.pdj !== rdj);
    if (turning) {
      blitCarSprite(c, sx, sy, zoff, iso.carRowForWorldDir(c.pdi, c.pdj), c.pdi, c.pdj,
        0.65 * c.turnT / 0.16);
    }
    blitCarSprite(c, sx, sy, zoff, frame, rdi, rdj);
  }

  function drawPed(p) {
    const sx = isoX(p.i, p.j) - cam.x, sy = isoY(p.i, p.j) - cam.y;
    if (p.vimg) { // population variant sprite (validated: single figure, foot-anchored)
      const img = AssetLib.images[p.vimg];
      if (!img) return;
      // variant draw path lives in js/civanim.js so the shadow-ellipse fix
      // and the 2-frame leg cycle have one focused home.
      window.UproarCivAnim.drawVariantPed(ctx, p, img, cam, window.UproarIso);
      return;
    }
    let anim = 'Walk', f = 0;
    if (p.state === 'dead') {
      anim = 'Die';
      const per = M.chars.Die.frames_per_dir[p.dir];
      f = Math.min(per - 1, Math.floor(p.deadT * 10));
    } else if (p.state === 'flee') { anim = 'Run'; f = Math.floor(p.animT) % M.chars.Run.frames_per_dir[p.dir]; }
    else { anim = p.state === 'wander' ? 'Walk' : 'Idle'; f = Math.floor(p.animT) % M.chars[anim].frames_per_dir[p.dir]; }
    const img = AssetLib.images['ch_' + anim + '_' + p.dir + '_' + f];
    if (!img) return;
    ctx.save();
    ctx.translate(sx, sy);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 12, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(img, -img.width * PED_SCALE / 2, -img.height * PED_SCALE, img.width * PED_SCALE, img.height * PED_SCALE);
    ctx.restore();
  }

  // Shared screen geometry for rendering, climb-eating, and punch-smashing.
  function windowScreenPos(b, w, facePx, camx, camy) {
    return window.UproarWindows.screenPos(b, w, camx, camy, iso);
  }
  function drawDoors(b, bx, by, c2) {
    c2 = c2 || ctx;
    for (const d of b.doors || []) {
      const ww = d.w, hh = d.h;
      c2.save();
      c2.translate(bx + d.dx, by + d.dy);
      c2.transform(1, d.shear, 0, 1, 0, 0);
      c2.beginPath();c2.rect(-ww / 2, -hh / 2, ww, hh);c2.clip();
      c2.fillStyle = '#10151b';
      c2.fillRect(-ww / 2, -hh / 2, ww, hh);
      const leaf = window.UproarWindows.doorLeafBox(d);
      c2.fillStyle = window.UproarWindows.hashId(d.id) % 2 ? '#4c392b' : '#354d58';
      c2.fillRect(leaf.x, leaf.y, leaf.w, leaf.h);
      c2.strokeStyle = 'rgba(190,205,190,0.65)';
      c2.strokeRect(leaf.x, leaf.y, leaf.w, leaf.h);
      c2.fillStyle = '#d7c36a';
      c2.fillRect(leaf.x + leaf.w * 0.72, leaf.y + leaf.h * 0.5, 1.5, 1.5);
      c2.restore();
      c2.save();
      c2.translate(bx + d.dx, by + d.dy);
      c2.transform(1, d.shear, 0, 1, 0, 0);
      c2.strokeStyle = 'rgba(15,13,18,0.85)';
      c2.lineWidth = 1;
      c2.strokeRect(-ww / 2, -hh / 2, ww, hh);
      c2.restore();
    }
  }


  // Facade window set, parameterized by target context + anchor so both the
  // live renderer and the one-shot collapse snapshot paint the exact same
  // appearance. `frozen` bakes the fire flicker (collapse freezes animation).
  function drawWindowSet(b, ax, ay, c2, frozen) {
    // snapshot mode (frozen): coordinates relative to the SE anchor — pass the
    // anchor's absolute screen pos as the "cam" so screenPos subtracts it.
    const camx = frozen ? isoX(b.bx + b.fw, b.by + b.fh) : cam.x;
    const camy = frozen ? isoY(b.bx + b.fw, b.by + b.fh) : cam.y;
    const artSlots = b.windows.length && b.windows[0].dx !== undefined;
    for (const [wi, w] of b.windows.entries()) {
      if (w.none) continue;
      const stableHash = window.UproarWindows.hashId(w.id || b.imgIndex + ':' + wi);
      const pixIndex = WINDOW_PEDS.length ? stableHash % WINDOW_PEDS.length : -1;
      const pixPed = pixIndex >= 0 ? AssetLib.images[WINDOW_PEDS[pixIndex]] : null;
      const ped = pixPed && pixPed.width > 0 ? pixPed : AssetLib.images['ch_Idle_0_0'];
      const p = artSlots ? { x: ax + w.dx, y: ay + w.dy } : windowScreenPos(b, w, 64, camx, camy);
      const sc = artSlots ? 1 : Math.min(1.15, Math.max(0.7, b.s / 0.62 * 0.62 + 0.3));
      const ww = artSlots ? (w.w || 14) : 12 * sc;
      const hh = artSlots ? (w.h || 15) : 14 * sc;
      const damage = 1 - b.hp / b.maxHp;
      const fire = damage > 0.3 && stableHash % 3 === 0;
      c2.save();
      c2.translate(p.x, p.y);
      c2.transform(1, artSlots ? w.shear : w.face === 'S' ? 0.5 : -0.5, 0, 1, 0, 0);
      c2.beginPath();c2.rect(-ww / 2, -hh / 2, ww, hh);c2.clip();
      c2.fillStyle = w.occ && !w.eaten ? '#3b3227' : '#141a22';
      c2.fillRect(-ww / 2, -hh / 2, ww, hh);
      if (w.occ && !w.eaten && ped) {
        const box = window.UproarWindows.occupantBox(w, ped, WINDOW_PED_HEIGHT, sc);
        c2.drawImage(ped, box.x, box.y, box.w, box.h);
      }
      const sashH = hh * 0.56;
      const openAmount = w.openAmount || 0;
      const sashY = hh / 2 - sashH - openAmount * hh * 0.5;
      c2.fillStyle = 'rgba(100,158,180,0.28)';
      c2.fillRect(-ww / 2, -hh / 2, ww, hh - sashH);
      c2.fillStyle = 'rgba(100,158,180,0.42)';
      c2.fillRect(-ww / 2, sashY, ww, sashH);
      c2.strokeStyle = 'rgba(190,220,220,0.55)';
      c2.strokeRect(-ww / 2, sashY, ww, sashH);
      c2.beginPath();
      c2.moveTo(-ww * 0.3, sashY + sashH * 0.2);
      c2.lineTo(ww * 0.15, sashY + sashH * 0.55);
      c2.stroke();
      if (fire) {
        c2.fillStyle = frozen ? 'rgba(255,105,35,0.55)'
          : `rgba(255,105,35,${0.5 + Math.sin(state.time * 11 + stableHash % 100) * 0.18})`;
        c2.fillRect(-ww / 2, -hh / 2, ww, hh);
      }
      c2.restore();
      c2.save();
      c2.translate(p.x, p.y);
      c2.transform(1, artSlots ? w.shear : w.face === 'S' ? 0.5 : -0.5, 0, 1, 0, 0);
      c2.strokeStyle = 'rgba(15,13,18,0.8)';
      c2.lineWidth = 1;
      c2.strokeRect(-ww / 2, -hh / 2, ww, hh);
      c2.restore();
    }
  }

  // crack overlay (same palette/motion as before, on any context)
  function drawCracks(b, ax, ay, c2) {
    const img = AssetLib.images[iso.buildingImageKey(b)];
    if (!img) return;
    const dmg = 1 - b.hp / b.maxHp;
    c2.save();
    c2.globalAlpha = Math.min(0.85, dmg + 0.2);
    c2.strokeStyle = '#1d1d24';
    c2.lineWidth = 2;
    const cy = ay - img.height * b.s * 0.5;
    for (let k = 0; k < 3 + dmg * 5; k++) {
      c2.beginPath();
      let px = ax + rndSeed(k * 7 + b.bx * 13, -img.width * 0.25, img.width * 0.25);
      let py = cy + rndSeed(k * 31 + b.by * 7, -img.height * 0.3, 10);
      c2.moveTo(px, py);
      for (let seg = 0; seg < 3; seg++) {
        px += rndSeed(k * 11 + seg * 5 + b.bx, -14, 14);
        py += rndSeed(k * 17 + seg * 9 + b.by, 4, 16);
        c2.lineTo(px, py);
      }
      c2.stroke();
    }
    c2.restore();
  }

  // story-banded damage overlay: cracks clipped to each damaged story's
  // facade band, plus a heavy rubble-notch state for fully destroyed stories.
  // Works on any context (live renderer and the collapse snapshot).
  function drawStoryDamage(b, ax, ay, c2) {
    if (!b.stories || !b.roofH) return;
    const n = b.stories.length, h = b.roofH / n;
    const img = AssetLib.images[iso.buildingImageKey(b)];
    if (!img) return;
    const cw = img.width * b.s;
    c2.save();
    // stay on the facade (same clip idea as drawHoles)
    c2.beginPath();
    c2.rect(ax - cw / 2, ay - img.height * b.s, cw, img.height * b.s);
    c2.clip();
    for (let k = 0; k < n; k++) {
      const st = b.stories[k];
      if (st.frac >= 1 && !st.dead) continue;
      const yLo = ay - (k + 1) * h, yHi = ay - k * h;   // screen band (y up = minus)
      c2.save();
      c2.beginPath();
      c2.rect(ax - cw / 2, yLo, cw, h);
      c2.clip();
      const dmg = 1 - st.frac;
      if (st.dead) {
        // heavy damage state: dense dark cracks + rubble notch blobs
        c2.globalAlpha = 0.85;
        c2.strokeStyle = '#15151c';
        c2.lineWidth = 3;
        for (let s2 = 0; s2 < 8; s2++) {
          c2.beginPath();
          let px = ax + rndSeed(k * 101 + s2 * 13 + b.bx * 7, -cw * 0.3, cw * 0.3);
          let py = yLo + rndSeed(k * 57 + s2 * 29 + b.by * 7, 4, h - 4);
          c2.moveTo(px, py);
          for (let seg = 0; seg < 3; seg++) {
            px += rndSeed(k * 11 + s2 * 5 + seg + b.bx, -16, 16);
            py += rndSeed(k * 17 + s2 * 9 + seg + b.by, 4, 14);
            c2.lineTo(px, py);
          }
          c2.stroke();
        }
        c2.fillStyle = '#1a1a22';
        for (let d = 0; d < 5; d++)
          c2.fillRect(ax + rndSeed(k * 71 + d * 31 + b.bx, -cw * 0.28, cw * 0.28),
            yHi - rndSeed(k * 43 + d * 19 + b.by, 2, h * 0.45), 10 + d * 3, 4 + (d % 3) * 2);
      } else {
        c2.globalAlpha = Math.min(0.85, dmg + 0.2);
        c2.strokeStyle = '#1d1d24';
        c2.lineWidth = 2;
        const count = 2 + Math.floor(dmg * 4);
        for (let s2 = 0; s2 < count; s2++) {
          c2.beginPath();
          let px = ax + rndSeed(k * 91 + s2 * 13 + b.bx * 7, -cw * 0.25, cw * 0.25);
          let py = yLo + rndSeed(k * 37 + s2 * 29 + b.by * 7, 2, h - 6);
          c2.moveTo(px, py);
          for (let seg = 0; seg < 3; seg++) {
            px += rndSeed(k * 13 + s2 * 5 + seg + b.bx, -14, 14);
            py += rndSeed(k * 19 + s2 * 9 + seg + b.by, 3, 12);
            c2.lineTo(px, py);
          }
          c2.stroke();
        }
      }
      c2.restore();
    }
    c2.restore();
  }

  // climb-punch facade holes on any context
  function drawHoles(b, ax, ay, c2) {
    const holes = b.holes || [];
    if (!holes.length) return;
    // Holes live ONLY on their building's facade: clip to the sprite rect so
    // craters near the roof lip or facade edge can never spill onto the sky,
    // rubble, or a neighboring building. (ax, ay) is the sprite's
    // bottom-center anchor in both the live renderer and the collapse
    // snapshot, and the snapshot canvas already has 8 px of padding.
    const img = AssetLib.images[iso.buildingImageKey(b)];
    if (!img) return;
    const s = b.s;
    const cw = img.width * s, ch = img.height * s;
    c2.save();
    c2.beginPath();
    c2.rect(ax - cw / 2, ay - ch, cw, ch);
    c2.clip();
    for (const h of holes) {
      c2.save();
      c2.translate(ax + h.x, ay + h.y);
      c2.beginPath();
      const N = 10;
      for (let k = 0; k <= N; k++) {
        const a = k / N * Math.PI * 2;
        const rr = h.r * (0.8 + rndSeed(h.seed + k * 7, 0, 0.45));
        const px = Math.cos(a) * rr, py = Math.sin(a) * rr * 0.85;
        if (k === 0) c2.moveTo(px, py); else c2.lineTo(px, py);
      }
      c2.closePath();
      c2.fillStyle = '#0d1117';
      c2.fill();
      c2.strokeStyle = '#2a303a';
      c2.lineWidth = 2;
      c2.stroke();
      c2.fillStyle = '#3f4550';
      for (let k = 0; k < 3; k++) {
        const hx = rndSeed(h.seed + k * 41, -h.r * 0.7, h.r * 0.7);
        c2.fillRect(hx, rndSeed(h.seed + k * 17, -h.r * 0.4, h.r * 0.45), 4 + (k % 3) * 2, 3 + (k % 2) * 2);
      }
      c2.restore();
    }
    c2.restore();   // facade clip off
  }

  function drawBuilding(b) {
    if (b.dead) { drawCollapsedBuilding(b); return; }
    const img = AssetLib.images[iso.buildingImageKey(b)];
    if (!img) return;
    const sx = b.cx - cam.x, sy = b.cy - cam.y;
    const s = b.s;
    const cullX = img.width * s + 200, cullY = img.height * s + 200;
    if (sx < -cullX || sx > canvas.width + cullX || sy < -cullY || sy > canvas.height + cullY) return;
    // anchor: bottom-center of sprite at the footprint diamond's bottom vertex
    const bx = isoX(b.bx + b.fw, b.by + b.fh) - cam.x;
    const by = isoY(b.bx + b.fw, b.by + b.fh) - cam.y;
    // voxel prototype (js/voxel.js): the baked ply2d frame replaces the sprite
    if (b.voxel && b.voxel.canvas) {
      const v = b.voxel;
      ctx.drawImage(v.canvas, v.dx - cam.x, v.dy - cam.y,
        v.canvas.width * v.k, v.canvas.height * v.k);
    } else {
      ctx.drawImage(img, bx - img.width * s / 2, by - img.height * s, img.width * s, img.height * s);
    }
    // Facade placeholders use the asset's own rectangle dimensions. Large
    // windows can hold people; small panes only light up with damage/fire.
    if (b.windows) drawWindowSet(b, bx, by, ctx, false);
    drawDoors(b, bx, by, ctx);
    // crackage overlay
    if (b.hp < b.maxHp * 0.7) drawCracks(b, bx, by, ctx);
    // story-banded cracks/heavy damage (prototype per-floor structural state)
    drawStoryDamage(b, bx, by, ctx);
    // climb-punch holes: persistent facade craters, same dark palette as the
    // crack overlay; jagged silhouette via deterministic per-hole seed.
    if (b.holes && b.holes.length) drawHoles(b, bx, by, ctx);
  }

  // ---------- pancake collapse rendering (docs/collapse-pancake.md) ----------
  // The cached snapshot is sliced bottom-up: intact upper bands translate down
  // rigidly and unscaled; only the failing band compresses; the roof cap rides
  // the stack, then buries behind the rubble crest. Ground anchor is fixed,
  // width is always 1.0, and nothing fades.
  function drawCollapsedBuilding(b) {
    const col = b.col;
    const img = AssetLib.images[iso.buildingImageKey(b)];
    if (!col || !img) return;                 // defensive: never a silent hole
    const bx = isoX(b.bx + b.fw, b.by + b.fh) - cam.x;
    const by = isoY(b.bx + b.fw, b.by + b.fh) - cam.y;
    // voxel shatter (js/voxel.js): no bands, no roof cap — the building was
    // emitted as ballistic chunks at collapse; only the rubble pile remains.
    if (b.voxelShatter) {
      const reveal = Math.max(0, Math.min(1, ((b.collapseAge || 0) - 0.04) / 0.24));
      if (reveal > 0) drawRubble(b, bx, by, reveal);
      return;
    }
    const TL = window.UproarCollapse.TL;
    const age = b.collapseAge || 0;
    const cullX = col.snap.width + 200;
    if (bx < -cullX || bx > canvas.width + cullX) return;
    ctx.save();
    ctx.imageSmoothingEnabled = false;        // crisp slices, no bright seams
    if (age < TL.impactEnd) {
      const fr = window.UproarCollapse.bandFrames(col.plan, age);
      // one shared stack jitter (bounded 0-2 px) so the upper mass stays coherent
      let jit = 0;
      for (const f of fr.bands) if (Math.abs(f.jitter) > Math.abs(jit)) jit = f.jitter;
      const dstX = Math.round(bx - col.snap.width / 2 + jit);
      for (const f of fr.bands) {
        const hDst = f.topR - f.bottomR;
        if (hDst <= 0 || f.srcH <= 0) continue;
        const srcY = col.ay - f.srcFromBottom - f.srcH;
        ctx.drawImage(col.snap, 0, srcY, col.snap.width, f.srcH,
          dstX, Math.round(by - f.topR), col.snap.width, hDst);
      }
      // rigid roof cap — never scaled; buries behind the rubble crest
      if (age >= TL.crushEnd - 0.001 || fr.stackH < col.plan.totalH) {
        const drop = window.UproarCollapse.roofDrop(col.burialDist, age);
        const capTop = by - fr.stackH - col.capH + drop;
        if (capTop < by - col.rubbleCrest * 0.6)
          ctx.drawImage(col.snap, 0, col.capSrcY, col.snap.width, col.capH,
            dstX, Math.round(capTop), col.snap.width, Math.round(col.capH));
      }
    }
    // rubble: generated once at collapse start, revealed as material fails
    // (fully present before the final impact — never a post-vanish fade-in)
    const reveal = Math.max(0, Math.min(1, (age - 0.18) / 0.30));
    if (reveal > 0) drawRubble(b, bx, by, reveal);
    ctx.restore();
  }

  function drawRubble(b, bx, by, reveal) {
    const r = b.col.rubble;
    ctx.save();
    ctx.globalAlpha = reveal;
    for (const ch of r.chunks) {              // rear-to-front, footprint-shaped
      ctx.fillStyle = ch.color;
      ctx.fillRect(Math.round(bx + ch.x - ch.w / 2), Math.round(by + ch.y - ch.h),
        ch.w, ch.h);
    }
    // dark contact edge along the two visible front edges of the footprint
    ctx.strokeStyle = '#23262c';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - b.fw * HALF_W * 0.95, by - b.fw * HALF_H * 0.95);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + b.fh * HALF_W * 0.95, by - b.fh * HALF_H * 0.95);
    ctx.stroke();
    ctx.restore();
  }

  // deterministic pseudo-random so cracks don't flicker
  function rndSeed(seed, a, b) {
    const x = Math.sin(seed * 127.1) * 43758.5453;
    const f = x - Math.floor(x);
    return a + f * (b - a);
  }

  function drawProp(p) {
    const sx = p.x - cam.x, sy = p.y - cam.y;
    if (sx < -80 || sx > canvas.width + 80 || sy < -200 || sy > canvas.height + 80) return;
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.beginPath();
    ctx.ellipse(sx, sy - 2, Math.max(6, p.img.width * 0.18), 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.drawImage(p.img, sx - p.img.width / 2, sy - p.img.height, p.img.width, p.img.height);
  }

  // collapse dust / debris chips draw at their GROUND depth (painter queue)
  function drawParticle(p) {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    if (p.kind === 'dust') {
      const f = Math.min(1, p.t / p.life);
      // discrete size steps (6-10 px growing to 16-28 px), never a smooth inflate
      const wNow = p.w0 + (p.w1 - p.w0) * (Math.floor(f * 3) / 2);
      const fade = f < 0.7 ? 1 : Math.max(0, 1 - (f - 0.7) / 0.3);
      ctx.globalAlpha = p.alpha * fade;
      ctx.drawImage(p.stamp, Math.round(p.x - cam.x - wNow / 2),
        Math.round(p.y - cam.y - wNow / 2), Math.round(wNow), Math.round(wNow));
    } else if (p.kind === 'chip') {
      if (p.shadow && p.z > 3) {           // landing shadow: larger fragments only
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.beginPath();
        ctx.ellipse(Math.round(p.gx - cam.x), Math.round(p.gy - cam.y), 4, 2, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(p.gx - cam.x - p.w / 2),
        Math.round(p.gy - cam.y - p.z - p.h / 2), p.w, p.h);
    } else if (p.kind === 'ring') {
      // ground shockwave: expanding iso ellipse on the ground plane (0.25 s)
      const rf = window.UproarThrowFx.ringFrame(p.t, p);
      if (rf.alpha > 0) {
        ctx.strokeStyle = 'rgba(255,240,200,' + rf.alpha.toFixed(3) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(Math.round(p.gx - cam.x), Math.round(p.gy - cam.y),
          Math.round(rf.rx), Math.round(rf.ry), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawParticles() {
    for (const p of particles) {
      if (p.gy !== undefined) continue;    // collapse particles live in the ents queue
      if (p.kind === 'flash') {
        // impact flash: bright stepped square for ~2 frames, then gone
        ctx.globalAlpha = Math.min(1, p.life * 12);
        const w = p.w || 40;
        ctx.fillStyle = '#fff6d8';
        ctx.fillRect(p.x - cam.x - w / 2, p.y - cam.y - w / 2, w, w);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(p.x - cam.x - w / 4, p.y - cam.y - w / 4, w / 2, w / 2);
        continue;
      }
      ctx.globalAlpha = Math.min(1, p.life * 2);
      ctx.fillStyle = p.color;
      if (p.soft) {
        ctx.globalAlpha *= 0.55;
        ctx.beginPath();
        ctx.arc(p.x - cam.x, p.y - p.z - cam.y, p.s * 1.4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(p.x - cam.x - p.s / 2, p.y - p.z - cam.y - p.s / 2, p.s, p.s);
      }
    }
    ctx.globalAlpha = 1;
    ctx.font = 'bold 16px monospace';
    ctx.textAlign = 'center';
    const placedFloaters = window.UproarFloaters.layout(floaters, cam, label => ctx.measureText(label).width);
    for (const p of placedFloaters) {
      const f = p.f;
      ctx.globalAlpha = Math.min(1, f.life);
      ctx.fillStyle = '#000';
      ctx.fillText(p.txt, p.x + 2, p.y + 2);
      ctx.fillStyle = f.color;
      ctx.fillText(p.txt, p.x, p.y);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  function drawHUD() {
    ctx.save();
    ctx.fillStyle = 'rgba(10,10,18,0.75)';
    ctx.fillRect(8, 8, 470, 104);
    ctx.fillStyle = '#ffe066';
    ctx.font = 'bold 22px monospace';
    ctx.fillText('SCORE ' + state.score, 18, 34);
    ctx.font = '14px monospace';
    ctx.fillStyle = '#cfd2d6';
    const pct = destructionPct();
    ctx.fillText('CITY DESTROYED: ' + pct + '%   BLOCK ' + state.block + ' — ' + Math.max(0, Math.ceil(state.blockT)) + 's — QUOTA ' + (state.killedBlock || 0) + '/' + state.quota, 18, 54);
    // police pressure bar — its own row, labeled
    const pres = state.pressure || 0;
    ctx.fillStyle = '#22262e';
    ctx.fillRect(18, 78, 300, 10);
    ctx.fillStyle = pres > 0.6 ? '#ff5f5f' : '#ffb703';
    ctx.fillRect(18, 78, 300 * pres, 10);
    ctx.fillStyle = '#cfd2d6';
    ctx.fillText('POLICE PRESSURE', 326, 88);
    // health bar
    ctx.fillStyle = '#33383f';
    ctx.fillRect(18, 62, 300, 14);
    ctx.fillStyle = state.health > 40 ? '#7dff5a' : '#ff5f5f';
    ctx.fillRect(18, 62, 300 * Math.max(0, state.health) / 100, 14);
    ctx.fillStyle = '#cfd2d6';
    ctx.fillText('GROM health', 326, 74);
    // controls
    if (helpVisible && state.time < 12) {
      ctx.fillStyle = 'rgba(10,10,18,0.6)';
      ctx.fillRect(canvas.width - 340, canvas.height - 136, 332, 128);
      ctx.fillStyle = '#9fe8a0';
      ctx.font = '13px monospace';
      ctx.fillText('WASD/arrows walk · Z/J punch · X/K kick', canvas.width - 328, canvas.height - 114);
      ctx.fillText('SPACE hold, move into building = climb', canvas.width - 328, canvas.height - 96);
      ctx.fillText('SPACE on roof = jump off · Z = punch DOWN', canvas.width - 328, canvas.height - 78);
      ctx.fillText('E grab car / eat pedestrian / throw', canvas.width - 328, canvas.height - 60);
      ctx.fillText('H toggle help · R restart', canvas.width - 328, canvas.height - 42);
    } else {
      ctx.fillStyle = 'rgba(10,10,18,0.65)';
      ctx.fillRect(canvas.width - 104, canvas.height - 30, 96, 22);
      ctx.fillStyle = '#9fe8a0';
      ctx.font = '12px monospace';
      ctx.fillText('H — HELP', canvas.width - 94, canvas.height - 15);
    }
    // "GOAL" progress on collapsed near-completion
    if (pct >= 45 && pct < 60) {
      ctx.fillStyle = '#ff5f5f';
      ctx.font = 'bold 20px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('ALMOST THERE — ' + (60 - pct) + '% TO GO', canvas.width / 2, 40);
      ctx.textAlign = 'left';
    }
    if (monster.on === 'roof') {
      ctx.fillStyle = '#7dff5a';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('ON THE ROOF — Z/X PUNCH DOWN · SPACE JUMP OFF', canvas.width / 2, canvas.height - 20);
      ctx.textAlign = 'left';
    }
    if (monster.held) {
      ctx.fillStyle = '#7dff5a';
      ctx.font = 'bold 16px monospace';
      ctx.fillText('CAR IN HAND — PRESS E TO THROW!', canvas.width / 2 - 130, canvas.height - 20);
    }
    ctx.restore();
  }

  // Window motion advances on simulation time for every building, including
  // offscreen windows. Nearby occupied facade windows open as GROM climbs past.
  function updateWindows(dt) {
    const m = monster;
    for (const b of buildings) {
      if (b.dead || !b.windows) continue;
      for (const w of b.windows) {
        let open = false;
        if (m && m.on === 'climb' && m.b === b && w.occ && !w.eaten) {
          const p = windowScreenPos(b, w, 64, 0, 0);
          open = Math.abs(m.z - p.v) < 50;
        }
        window.UproarWindows.setWindowOpen(w, open);
        window.UproarWindows.advanceWindow(w, dt);
      }
      for (const d of b.doors || []) {
        const at = window.UproarWindows.doorApproach(b, d);
        const nearMonster = m && (d.street ? Math.hypot(m.i - at.i, m.j - at.j) < 1.15
          : m.b === b && (m.on === 'roof' || m.on === 'climb'));
        const nearPed = d.street && peds.some(p => p.state !== 'dead' && Math.hypot(p.i - at.i, p.j - at.j) < 0.55);
        window.UproarWindows.setWindowOpen(d, nearMonster || nearPed);
        window.UproarWindows.advanceWindow(d, dt);
        d.cycleT -= dt;
        if (d.street && d.cycleT <= 0) {
          const entering = peds.findIndex(p => p.state !== 'dead' && Math.hypot(p.i - at.i, p.j - at.j) < 0.5);
          if (entering >= 0) { peds.splice(entering, 1); d.entered++; } // enter through the open doorway
          else if (peds.length < 24) { spawnPed(false, at); d.exited++; } // step back out
          d.cycleT = 6 + window.UproarWindows.hashId(d.id) % 180 / 60;
        }
      }
    }
  }

  // ---------- main loop ----------
  let lastT = performance.now();
  function frame(now) {
    let dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    if (state.hitStop > 0) { state.hitStop -= dt; dt = 0; }  // micro freeze
    if (state.mode === 'play' || state.mode === 'over' || state.mode === 'won') {
      state.time += dt;
      // arcade block contract: 90s per block, quota, rising police pressure
      // (gated on 'play' so the timer doesn't keep running after a win/loss —
      // otherwise blockCleared would fire on top of the WIN/OVER overlay)
      if (state.mode === 'play') {
        state.blockT -= dt;
        state.pressure = Math.max(0, Math.min(1, 1 - state.blockT / (state.blockDur || 90)));
        if (state.blockT <= 0) blockCleared(true);
        updateMonster(dt);
        updateWindows(dt);
        updatePeds(dt);
        if (!riggedPed && rigLoadedCiv) riggedPed = { i: 9.0, j: 5.0, dir: 0, animT: 0, state: 'walk', speed: 0.4 };
        if (riggedPed) {
          const rp = riggedPed;
          rp.animT += dt * 4;
          const w = worldStep(rp.dir === 0 ? 0 : 1, rp.dir === 0 ? -1 : 1, rp.speed * 60, dt);
          rp.i += w.wi || 0; rp.j += w.wj || 0;
          if (rp.j < 4.0) { rp.dir = 1; } if (rp.j > 6.5) { rp.dir = 0; }
          rp.dir = rp.j <= 4.2 ? 1 : (rp.j >= 6.4 ? 0 : rp.dir);
        }
        updateCars(dt);
        updatePolice(dt);
        for (const b of buildings) if (b.dead && b.collapsing) updateCollapse(b, dt);
        for (const b of buildings) if (b.dead && b.voxelShatter)
          b.collapseAge = Math.min(1.5, (b.collapseAge || 0) + dt);   // shatter timeline (walkable at 0.70)
        checkWin();
        // City victory takes precedence when one collapse satisfies both goals.
        if (state.mode === 'play' && state.killedBlock >= state.quota) blockCleared(false);
      }
      updateParticles(dt);
      // camera follow (still works in over/won so the player can see where they died)
      const tx = isoX(monster.i, monster.j) - canvas.width / 2;
      const ty = isoY(monster.i, monster.j) - monster.z * 0.75 - canvas.height / 2;
      cam.x += (tx - cam.x) * Math.min(1, dt * 6);
      cam.y += (ty - cam.y) * Math.min(1, dt * 6);
      state.shake = Math.max(0, state.shake - dt * 30);
    }
    render();
    requestAnimationFrame(frame);
  }


  function drawRiggedPed() {
    const rp = riggedPed;
    const frame = Math.floor((state.time * 24) % walkClipRaw.end);
    const bones = BoneRig.sample('walk', frame);
    const front = AssetLib.images['summer_front'];
    if (!front) return;
    const face = (rp.dir >= 1 && rp.dir <= 3) ? -1 : 1; // west-ish flips
    const sx = isoX(rp.i, rp.j) - cam.x, sy = isoY(rp.i, rp.j) - cam.y;
    // ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 11, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    BoneRig.drawSpriteAt(bones, 'Torso', front, sx, sy, 48 / front.height, face === -1, {dy: 40});
  }
  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#12141c';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (state.shake > 0) {
      ctx.translate(rnd(-state.shake, state.shake), rnd(-state.shake, state.shake));
    }
    if (!monster) return;
    // visible tile range (min/max over screen corners; iso j grows toward screen bottom-left)
    const c0 = screenToIso(cam.x, cam.y), c1 = screenToIso(cam.x + canvas.width, cam.y),
      c2 = screenToIso(cam.x, cam.y + canvas.height), c3 = screenToIso(cam.x + canvas.width, cam.y + canvas.height);
    const iMin = Math.min(c0.i, c1.i, c2.i, c3.i), iMax = Math.max(c0.i, c1.i, c2.i, c3.i);
    const jMin = Math.min(c0.j, c1.j, c2.j, c3.j), jMax = Math.max(c0.j, c1.j, c2.j, c3.j);
    for (let j = Math.max(0, Math.floor(jMin) - 1); j <= Math.min(GRID_H - 1, Math.ceil(jMax) + 1); j++) {
      for (let i = Math.max(0, Math.floor(iMin) - 1); i <= Math.min(GRID_W - 1, Math.ceil(iMax) + 1); i++) {
        drawTile(tiles[j * GRID_W + i]);
      }
    }
    // ground-level: props
    for (const p of props) drawProp(p);
    // corpses under things
    for (const p of peds) if (p.state === 'dead') drawPed(p);
    // rubble (ground layer): the collapse is over the building image is gone
    // and only the rubble remains — drawn under everything at ground depth
    for (const b of buildings) if (b.dead && (b.collapseAge || 0) >= 0.70) drawBuilding(b);
    // depth-sorted entities: buildings (alive), cars, peds, monster, police
    const ents = [];
    // buildings sort by their FRONT (south) footprint vertex — center depth
    // under-orders tall buildings, making things in front of them draw on top
    // (reads as if standing on the roof). bFront = isoY(bx+fw, by+fh).
    const bFront = (b) => (b.bx + b.fw + b.by + b.fh) * 32;
    for (const b of buildings) if (!(b.dead && (b.collapseAge || 0) >= 0.70)) ents.push({ d: bFront(b), f: () => drawBuilding(b) });
    for (const c of cars) {
      if (c.held || c.dead) continue;
      ents.push({ d: isoY(c.i, c.j), f: () => drawCarSprite(c, isoX(c.i, c.j) - cam.x, isoY(c.i, c.j) - cam.y, c.z) });
    }
    for (const p of peds) if (p.state !== 'dead' && p.state !== 'eaten') ents.push({ d: isoY(p.i, p.j), f: () => drawPed(p) });
    // collapse dust / debris chips join the painter queue at their ground
    // positions — front-edge dust occludes the rubble, rear dust hides behind it
    for (const p of particles) if (p.gy !== undefined) ents.push({ d: p.gy, f: () => drawParticle(p) });
    // rigged civilian (forge pipeline)
    if (riggedPed && rigLoadedCiv && walkClipRaw) ents.push({ d: isoY(riggedPed.i, riggedPed.j) + 1, f: drawRiggedPed });
    if (police && !police.dead) ents.push({ d: isoY(police.i, police.j), f: () => drawCarSprite(police, isoX(police.i, police.j) - cam.x, isoY(police.i, police.j) - cam.y, 0) });
    // A falling GROM with a roof under him gets the same elevated depth so his
    // roof shadow renders above that building's sprite (he is above its roof
    // plane, so nothing on it can occlude him or the shadow).
    const fallShB = roofUnderMonster(monster);
    let md = (((monster.on === 'roof' || monster.on === 'climb' || monster.on === 'topout' || monster.on === 'ride') && monster.b) || fallShB)
      ? Math.max(isoY(monster.i, monster.j) + 1, bFront(monster.b || fallShB) + 2)
      : isoY(monster.i, monster.j) + 1;
    // a kaiju isn't hidden by buildings shorter than himself — small shops
    // that overlap him on screen must draw BEFORE him (no floating read).
    // Tall buildings used to be skipped entirely, which painted the facade
    // over him even when he stood IN FRONT of it: the front-corner sort key
    // under-orders his point depth along most of a wide building's south/east
    // face. A tall building only occludes him when he is NOT in its front
    // zone (behind/beside it); in front, it must draw before him like the
    // small shops. Climb/roof/topout positions stay inside the footprint, so
    // the roof occlusion hand-off (md = bFront + 2) is untouched.
    for (const b of buildings) {
      if (b.dead) continue;
      if (b.roofH > 150 && !iso.inFrontOfBuilding(b, monster.i, monster.j)) continue;
      const img = AssetLib.images[iso.buildingImageKey(b)];
      if (!img) continue;
      const bx2 = isoX(b.bx + b.fw, b.by + b.fh) - cam.x, by2 = isoY(b.bx + b.fw, b.by + b.fh) - cam.y;
      const sx = isoX(monster.i, monster.j) - cam.x, sy = isoY(monster.i, monster.j) - cam.y;
      const bw = img.width * b.s, bh = img.height * b.s;
      if (sx + 60 > bx2 - bw / 2 && sx - 60 < bx2 + bw / 2 && sy + 4 > by2 - bh && sy - 205 < by2) {
        md = Math.max(md, bFront(b) + 1);
      }
    }
    ents.push({ d: md, f: drawMonster });
    ents.sort((a, b) => a.d - b.d);
    for (const e of ents) e.f();
    drawParticles();
    if (rigVisible) {
      const bones = BoneRig.sample('idle', (state.time * 24) % 60);
      BoneRig.draw(ctx, bones, isoX(monster.i, monster.j) - cam.x, isoY(monster.i, monster.j) - cam.y - (monster.z || 0), 1.2, false);
    }
    // ghost redraw: if a tall building hides the monster, show a translucent
    // silhouette so the player never loses him (standard iso remedy)
    if (monsterOccluded()) {
      ctx.globalAlpha = 0.4;
      drawMonster(false);   // no shadow in the ghost pass — it must not bleed through the occluder
      ctx.globalAlpha = 1;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (state.mode !== 'title') drawHUD();
  }

  function monsterOccluded() {
    const m = monster;
    if (m.on === 'climb' || m.on === 'roof' || m.on === 'topout') return false;
    const md = isoY(m.i, m.j) + 1;
    const mx = isoX(m.i, m.j) - cam.x, my = isoY(m.i, m.j) - cam.y;
    const mw = 130, mhTop = 210;
    for (const b of buildings) {
      if (b.dead || b.roofH > 150 || (b.bx + b.fw + b.by + b.fh) * 32 <= md) continue;
      // he stands IN FRONT of this facade: he draws over it (the render loop
      // raises his sort key past it), so it must not count as an occluder or
      // the ghost silhouette would double-draw him on top of his own body
      if (iso.inFrontOfBuilding(b, m.i, m.j)) continue;
      const img = AssetLib.images[iso.buildingImageKey(b)];
      if (!img) continue;
      const bx = isoX(b.bx + b.fw, b.by + b.fh) - cam.x;
      const by = isoY(b.bx + b.fw, b.by + b.fh) - cam.y;
const bw = img.width * b.s, bh = img.height * b.s;
      if (mx + mw / 2 > bx - bw / 2 && mx - mw / 2 < bx + bw / 2 &&
          my - mhTop < by && my > by - bh) return true;
    }
    return false;
  }

  // debug/test hook (harmless in production)


  window.__uproar = { state, buildings, cars, peds, monster, police, particles, tiles, __ctx: ctx,
    get: () => ({ buildings, cars, peds, monster, police, particles, floaters, tiles, cam }),
    debug: { nextBlock, blockCleared, damageBuilding, collapseBuilding,
      impactExplosion, throwState: () => ({ throwT: monster && monster.throwT, released: monster && monster.throwReleased, held: !!(monster && monster.held) }),
      gromRig: () => ({ clips: Object.keys(GMROM_CLIPS), attack: monster && monster.attack,
        climbBones: GROM_CLIMB_BONES,
        climbBonesEnabled: (v) => { GROM_CLIMB_BONES = v; return GROM_CLIMB_BONES; },
        parts: GROM_PARTS.map(p => ({
        name: p.name, loaded: !!(AssetLib.images['grom_part_' + p.name] || {}).width })) }) }, keys, mode: () => state.mode };

  // bone rig (Skeletor export) — G toggles skeleton overlay over GROM
  safeFetch('assets/monsters/gator-rig.json', (t) => {
    if (BoneRig.load(t)) console.log('[uproar] gator rig loaded:', BoneRig.boneNames().length, 'bones');
  });
  // rigged civilian: walk-clip-driven pedestrian (forge pipeline)
  safeFetch('assets/civilians/civ-rig.json', (t) => {
    if (BoneRig.load(t)) { rigLoadedCiv = true; console.log('[uproar] civ rig loaded:', BoneRig.boneNames().length, 'bones'); }
  });
  safeFetch('tools/rigforge/character/summer_civ/build/rig.json', (t) => {
    try { walkClipRaw = JSON.parse(t).animations.walk; rigLoadedCiv = true; console.log('[uproar] walk clip loaded'); } catch (e) {}
  });
  AssetLib.load({ summer_front: 'assets/civilians/summer_front.png' }, () => {});

  // population variants: cut cut-sprites + their palette recolors
  safeFetch('assets/civilians/cut/manifest.json', (t) => {
    const m = JSON.parse(t);
    const list = {};
    let key = 0;
    const GOOD = ['construction', 'guard', 'jogger', 'punk_stud', 'beach_dad', 'summer', 'delivery_guy', 'nurse', 'big_bob', 'grandma', 'cool'];
    for (const master in m) {
      if (!GOOD.some(g => master.includes(g))) continue;
      for (const f of m[master]) {
      list['cutf_' + key] = 'assets/civilians/cut/' + f;
      PED_VARIANTS.push('cutf_' + key);
      key++;
      // recolor variants (r0/r1) when present
      for (const tag of ['_r0', '_r1']) {
        const base = f.replace('.png', tag + '.png');
        list['cutf_' + key] = 'assets/civilians/cut/' + base;
        PED_VARIANTS.push('cutf_' + key);
        key++;
      }
      }
    }
    AssetLib.load(list, () => {});
  });

  // PixelLab civilians share the same door-scale 18px street height as every
  // other variant and use explicit 8px occupants inside facade windows.
  safeFetch('assets/civilians/pixellab/manifest.json', (t) => {
    const files = JSON.parse(t);
    const list = {};
    for (const f of files) {
      const key = 'pix_' + f.replace(/\.png$/, '');
      list[key] = 'assets/civilians/pixellab/' + f;
      PED_VARIANTS.push(key);
      WINDOW_PEDS.push(key);
    }
    AssetLib.load(list, () => {});
  });

  // ---------- boot ----------
  for (const clip of ['idle', 'walk', 'punch', 'kick', 'climb']) {
    const url = 'tools/rigforge/character/grom/build/' +
      (clip === 'idle' ? 'rig.json' : clip + '_clip.json');
    safeFetch(url, (t) => { GMROM_CLIPS[clip] = JSON.parse(t); },
      e => console.error('[uproar] GROM clip failed; whole-sprite fallback:', clip, e));
  }
  overlayText.dataset.help = overlayText.textContent;
  document.getElementById('hint').textContent = 'UPROAR MVP';
  AssetLib.load(AssetLib.buildImageList(), () => {
    console.log('[uproar] assets loaded:', Object.keys(AssetLib.images).length, 'failed:', Object.values(AssetLib.images).filter((i) => !i.width).length);
    // bake road-aligned rotated car sprites once (residual 26.565°-22.5° per axis)
    if (window.UproarCarArt) window.UproarCarArt.build(AssetLib.images, ASSET_MANIFEST.cars);
    genWorld(); // pre-generate so the title screen shows the city behind the overlay
    // QA/debug hook for the voxel prototype verification (drives damageBuilding
    // + reads live state from tooling; not used by gameplay code).
    window.UproarVoxelHook = {
      damage: damageBuilding, buildings: () => buildings,
      monster: () => monster, cam: () => cam
    };
    overlay.style.background = 'rgba(10,8,20,0.55)';
    document.getElementById('loadProgress').value = 100;
    document.getElementById('loadStatus').textContent = '100% · city ready';
    document.getElementById('loading').classList.add('hidden');
    assetsReady = true;
    requestAnimationFrame(frame);
  }, (loaded, total) => {
    const pct = Math.round(loaded / total * 100);
    document.getElementById('loadProgress').value = pct;
    document.getElementById('loadStatus').textContent = pct + '% · ' + loaded + ' / ' + total + ' assets';
  });
})();
