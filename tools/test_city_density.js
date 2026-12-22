#!/usr/bin/env node
'use strict';
const fs=require('fs'),path=require('path'),vm=require('vm');
const ROOT=path.join(__dirname,'..'),fakeWindow={};const context=vm.createContext({window:fakeWindow});
vm.runInContext(fs.readFileSync(path.join(ROOT,'js','iso.js'),'utf8'),context);
const iso=fakeWindow.UproarIso;
const text=fs.readFileSync(path.join(ROOT,'js','assets-manifest.js'),'utf8');
const manifest=JSON.parse(text.match(/window\.ASSET_MANIFEST = (\{.*\});/s)[1]);
const list=manifest.buildings;
let seed=123456;const random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
let tall=0;const n=4000;
for(let i=0;i<n;i++){
 const b=list[iso.weightedBuildingIndex(list,random)];
 if(b.h-b.roofFrontY>=180)tall++;
}
const fraction=tall/n;
if(fraction<.82)throw new Error('Tall-building weighted fraction too low: '+fraction);
console.log('PASS tall-building weighted fraction',fraction.toFixed(3),'over',n,'seeded draws');
