#!/usr/bin/env node
'use strict';
// Monster shadow geometry (js/iso.js shadowShape + the roof/ground plane
// choice in drawMonster). Pure math only: shadow radii/alpha as a function
// of GROM's height above the surface the shadow sits on.
const fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..');
const vm=require('vm'),fakeWindow={};const context=vm.createContext({window:fakeWindow});
vm.runInContext(fs.readFileSync(path.join(ROOT,'js','iso.js'),'utf8'),context);
const iso=fakeWindow.UproarIso;
const near=(a,b)=>Math.abs(a-b)<1e-9;
// standing on the surface (roof, ground): exactly the classic ground shadow
const s0=iso.shadowShape(0);
if(!near(s0.rx,50)||!near(s0.ry,18)||!near(s0.a,0.5))throw new Error('On-surface shadow must match the classic ellipse 50/18 @ 0.5, got '+JSON.stringify(s0));
// monotone shrink + soften with height above the surface, never negative
let prev=s0;
for(const h of [40,120,240,360,459]){
  const s=iso.shadowShape(h);
  if(s.rx>=prev.rx||s.ry>=prev.ry||s.a>=prev.a)throw new Error('Shadow must shrink and soften with height at h='+h);
  if(s.rx<=0||s.ry<=0||s.a<0)throw new Error('Shadow geometry out of range at h='+h);
  prev=s;
}
// long fall: shadow fully faded by h>=460 (no hard blob far below him)
if(iso.shadowShape(460).a!==0||iso.shadowShape(900).a!==0)throw new Error('Shadow must fade out by h=460');
// never blows up on weird input
if(!Number.isFinite(iso.shadowShape(-20).rx)||!Number.isFinite(iso.shadowShape(undefined).rx))throw new Error('shadowShape must tolerate negative/undefined height');
// climb vs roof read: a climber at facade height 240 is roughly half-size and
// clearly softer than a roof-stander (h=0) — the visual distinction the task asks for
const climb=iso.shadowShape(240);
if(!(climb.rx<s0.rx*0.75)||!(climb.a<s0.a*0.4))throw new Error('High climb shadow not distinct from on-roof shadow');
console.log('PASS monster shadow geometry: on-surface 50/18@0.5, monotone shrink/soften, faded by h=460');
