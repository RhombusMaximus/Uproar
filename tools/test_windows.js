#!/usr/bin/env node
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const ROOT=path.join(__dirname,'..');
const fakeWindow={};
const context=vm.createContext({window:fakeWindow});
vm.runInContext(fs.readFileSync(path.join(ROOT,'js','iso.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(ROOT,'js','windows.js'),'utf8'),context);
const api=fakeWindow.UproarWindows;
if(!api)throw new Error('UproarWindows did not register');
const slots=JSON.parse(fs.readFileSync(path.join(ROOT,'tools','window_slots.json'),'utf8'));
let checked=0,occupiable=0;
for(const [stem,list] of Object.entries(slots)){
  const file=path.join(ROOT,'assets','city',stem+'.png');
  // Source dimensions are duplicated in the generated manifest; use the map's
  // own containing image metadata from the manifest rather than image decoding.
  const manifestText=fs.readFileSync(path.join(ROOT,'js','assets-manifest.js'),'utf8');
  const manifest=JSON.parse(manifestText.match(/window\.ASSET_MANIFEST = (\{.*\});/s)[1]);
  const info=[...manifest.buildings,...manifest.smallBuildings].find(b=>b.file.endsWith('/'+stem+'.png'));
  if(!info)throw new Error('Missing manifest entry '+stem);
  const img={width:info.w,height:info.h},s=.7;
  for(const source of list){
    for(const prior of list){
      if(prior===source)continue;
      const ix=Math.max(0,Math.min(source.x+source.w,prior.x+prior.w)-Math.max(source.x,prior.x));
      const iy=Math.max(0,Math.min(source.y+source.h,prior.y+prior.h)-Math.max(source.y,prior.y));
      const overlap=ix*iy/Math.min(source.w*source.h,prior.w*prior.h);
      if(source.shear===prior.shear&&overlap>.75)throw new Error('Duplicate window overlap '+stem);
    }
    const w=api.fromSource(source,img,s,()=>.1);
    const dx=(source.x+source.w/2-img.width/2)*s;
    const dy=(source.y+source.h/2-img.height)*s;
    const hh=Math.max(2,source.h-Math.abs(source.shear)*source.w)*s;
    if(Math.abs(w.dx-dx)>1e-9||Math.abs(w.dy-dy)>1e-9)throw new Error('Center mismatch '+stem);
    if(Math.abs(w.w-source.w*s)>1e-9||Math.abs(w.h-hh)>1e-9)throw new Error('Bounds mismatch '+stem);
    if(w.shear!==source.shear)throw new Error('Facade mismatch '+stem);
    const eligible=source.occupiable&&hh>=8;
    if(w.occupiable!==eligible||w.occ!==eligible)throw new Error('Occupancy gate mismatch '+stem);
    if(api.fromSource(source,img,s,()=>.9).occ)throw new Error('High occupancy roll spawned '+stem);
    const box=api.occupantBox(w,{width:20,height:44},8,1);
    if(!(box.w>0&&box.h>0&&box.h<=w.h&&box.w<=w.w))throw new Error('Occupant overflow '+stem);
    checked++;if(eligible)occupiable++;
  }
}
const iso=fakeWindow.UproarIso,b={bx:2,by:3,fw:2,fh:2};
const art=api.screenPos(b,{dx:10,dy:-80,v:80,h:12},5,7,iso);
if(art.x!==iso.isoX(4,5)+10-5||art.y!==iso.isoY(4,5)-80-7||art.rowH!==12)throw new Error('Art screen position mismatch');
const grid={face:'S',row:1,col:2,floors:4,cols:4};
b.roofH=120;
const faceLen=b.fw*64*.8,step=faceLen/grid.cols,along=(grid.col+.5)*step;
const rowH=Math.max(26,(b.roofH*.55)/grid.floors);
const expected={x:iso.isoX(4,5)-along,y:iso.isoY(4,5)-Math.abs(along)*.5-rowH*(grid.row+.75)};
const gp=api.screenPos(b,grid,0,0,iso);
if(gp.x!==expected.x||gp.y!==expected.y)throw new Error('Grid screen position mismatch');
// User-reported alignment regressions: Sunset Tides' center spine and the
// brown brick families' uniform leftward correction.
if(slots.pinkhotel_master[4].shear!==.5||slots.pinkhotel_master[11].shear!==.5)throw new Error('Sunset Tides center windows have flipped shear');
const correctionSentinels=[['brownlight_master_1',0,105],['brownlight_master_2',0,74],['brownold_master_1',0,21],['brownold_master_2',4,21],['brownold_master_3',11,161]];
for(const [stem,index,x] of correctionSentinels)if(slots[stem][index].x!==x)throw new Error('Brown brick x correction missing '+stem);
console.log(`PASS ${checked} per-asset windows; ${occupiable} occupiable; centers, sheared bounds, occupancy rolls and occupant fit`);
