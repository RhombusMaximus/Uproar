#!/usr/bin/env node
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const ROOT=path.join(__dirname,'..'),fakeWindow={};
const context=vm.createContext({window:fakeWindow});
vm.runInContext(fs.readFileSync(path.join(ROOT,'js','windows.js'),'utf8'),context);
const api=fakeWindow.UproarWindows;
const door=api.fromSource({id:'shop-door',kind:'door',x:20,y:40,w:24,h:60,shear:.5,openable:true},{width:100,height:120},1,()=>0);
if(door.kind!=='door'||door.id!=='shop-door'||!door.openable||door.occ||!(door.cycleT>0)||door.entered!==0||door.exited!==0)throw new Error('Door identity/capability mismatch');
if(api.hashId(door.id)!==api.hashId(door.id)||api.hashId('door-a')===api.hashId('door-b'))throw new Error('Stable hash failed');
const approach=api.doorApproach({bx:4,by:4,fw:2,fh:2},{dx:-32,shear:.5});
if(approach.i!==5.5||approach.j!==6.45)throw new Error('Door approach projection failed');
const closed=api.doorLeafBox(door);
api.setWindowOpen(door,true);for(let i=0;i<18;i++)api.advanceWindow(door,1/60);
const open=api.doorLeafBox(door);
if(closed.x===open.x||closed.y!==open.y||closed.w!==open.w||closed.h!==open.h)throw new Error('Door leaf did not slide in plane');
if(door.openAmount!==1)throw new Error('Door did not open');
const upper=api.fromSource({kind:'door',street:false,x:10,y:10,w:20,h:40,shear:-.5,openable:true},{width:80,height:100},1,()=>0);
if(upper.street!==false)throw new Error('Elevated door lost street=false classification');
api.setWindowOpen(door,false);for(let i=0;i<24;i++)api.advanceWindow(door,1/60);
if(door.openAmount!==0)throw new Error('Door did not close');
const map=JSON.parse(fs.readFileSync(path.join(ROOT,'tools','door_slots.json'),'utf8'));
const ids=new Set();let total=0,street=0;
for(const [stem,list] of Object.entries(map))for(const source of list){
 if(ids.has(source.id))throw new Error('Duplicate door ID '+source.id);ids.add(source.id);total++;if(source.street)street++;
 const runtime=api.fromSource(source,{width:1000,height:1000},.7,()=>0);
 if(runtime.kind!=='door'||runtime.id!==source.id||runtime.street!==source.street)throw new Error('Door map conversion failed '+stem);
}
if(total!==55||street!==44)throw new Error('Door coverage changed unexpectedly: '+total+'/'+street);
console.log(`PASS door identity, in-plane sliding, fixed-size leaf and deterministic open/close; ${total} mapped doors (${street} street)`);
