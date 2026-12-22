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
const reference=JSON.parse(fs.readFileSync(path.join(ROOT,'tools','window_reference.json'),'utf8'));
const referenceErrors=require('./window_reference_qa.js')(slots,reference);
if(referenceErrors.length)throw new Error(referenceErrors.join('; '));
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
    if(box.x<-w.w/2||box.x+box.w>w.w/2||box.y<-w.h/2||box.y+box.h>w.h/2)throw new Error('Occupant edge escape '+stem);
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
// Fixed-tick sliding-window animation, including reversal and fixed panes.
const fixture=api.fromSource({x:20,y:20,w:30,h:40,shear:.5,occupiable:true,openable:true,id:'fixture'}, {width:100,height:100},1,()=>0);
if(fixture.id!=='fixture'||fixture.openAmount!==0||fixture.targetOpen!==0)throw new Error('Animation initial state missing');
api.setWindowOpen(fixture,true);
for(let i=0;i<18;i++)api.advanceWindow(fixture,1/60);
if(fixture.openAmount!==1)throw new Error('Window did not open in 18 ticks');
api.setWindowOpen(fixture,false);
for(let i=0;i<24;i++)api.advanceWindow(fixture,1/60);
if(fixture.openAmount!==0)throw new Error('Window did not close in 24 ticks');
api.setWindowOpen(fixture,true);for(let i=0;i<9;i++)api.advanceWindow(fixture,1/60);
if(Math.abs(fixture.openAmount-.5)>.0001)throw new Error('Half-open fixture failed');
api.setWindowOpen(fixture,false);api.advanceWindow(fixture,1/60);
if(Math.abs(fixture.openAmount-(.5-1/24))>.0001)throw new Error('Reversal was not continuous');
const fixed=api.fromSource({x:20,y:20,w:10,h:12,shear:-.5,occupiable:false,openable:false,id:'fixed'}, {width:100,height:100},1,()=>0);
api.setWindowOpen(fixed,true);api.advanceWindow(fixed,1);
if(fixed.openAmount!==0||fixed.targetOpen!==0)throw new Error('Fixed pane opened');
console.log(`PASS ${checked} per-asset windows; ${occupiable} occupiable; centers, sheared bounds, occupancy rolls and occupant fit`);
