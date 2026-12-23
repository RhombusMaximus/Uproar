#!/usr/bin/env node
'use strict';
const fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..');
const fronts=JSON.parse(fs.readFileSync(path.join(ROOT,'tools','roof_fronts.json'),'utf8'));
const text=fs.readFileSync(path.join(ROOT,'js','assets-manifest.js'),'utf8');
const manifest=JSON.parse(text.match(/window\.ASSET_MANIFEST = (\{.*\});/s)[1]);
const all=[...manifest.buildings,...manifest.smallBuildings];let checked=0;
for(const b of all){
 const stem=b.file.split('/').pop().replace('.png',''),y=fronts[stem];
 if(!Number.isFinite(y)||y<=0||y>=b.h)throw new Error('Invalid roof front '+stem);
 if(b.roofFrontY!==y)throw new Error('Manifest roof front mismatch '+stem);
 const wallHeight=(b.h-y)*.7;
 if(!(wallHeight>20&&wallHeight<b.h*.7))throw new Error('Implausible wall height '+stem);
 checked++;
}
if(checked!==37)throw new Error('Roof coverage '+checked);
const vm=require('vm'),fakeWindow={};const context=vm.createContext({window:fakeWindow});
vm.runInContext(fs.readFileSync(path.join(ROOT,'js','iso.js'),'utf8'),context);
const clamped=fakeWindow.UproarIso.clampRoofPoint({bx:8,by:4,fw:2,fh:2},8.93,5.73);
if(clamped.i!==9||clamped.j!==5)throw new Error('Roof entry does not center GROM on a small roof');
// top-out target: a facade-edge grip point must move GROM onto the roof plane
const hoist=fakeWindow.UproarIso.clampRoofPoint({bx:8,by:4,fw:2,fh:2},8.0,5.0);
if(hoist.i<8+1||hoist.j<4+1||hoist.i>8+2-1||hoist.j>4+2-1)throw new Error('Top-out target leaves GROM off the roof');
const bigHoist=fakeWindow.UproarIso.clampRoofPoint({bx:2,by:2,fw:4,fh:4},3.5,3.5);
if(bigHoist.i!==3.5||bigHoist.j!==3.5)throw new Error('Top-out target must not shift interior grip points');
if(fakeWindow.UproarIso.buildingImageKey({small:true,imgIndex:3})!=='sbld_3'||fakeWindow.UproarIso.buildingImageKey({small:false,imgIndex:2})!=='bld_2')throw new Error('Small-building render key mismatch');
const rb={bx:8,by:4,fw:2,fh:2,cy:512,s:.7,roofFrontY:91},ri={width:196,height:273};
const rearY=fakeWindow.UproarIso.roofSurfaceY(rb,512,ri),frontY=fakeWindow.UproarIso.roofSurfaceY(rb,384,ri);
if(Math.abs(rearY-320.9)>.001||Math.abs(frontY-384.6)>.001)throw new Error('Roof plane interpolation mismatch '+rearY+'/'+frontY);
console.log('PASS 37 roof-front landmarks and wall-height conversions');
