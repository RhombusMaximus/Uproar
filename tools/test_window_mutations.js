#!/usr/bin/env node
'use strict';
const fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'..');
const audit=require('./window_reference_qa.js');
const original=JSON.parse(fs.readFileSync(path.join(ROOT,'tools','window_slots.json'),'utf8'));
const reference=JSON.parse(fs.readFileSync(path.join(ROOT,'tools','window_reference.json'),'utf8'));
const clone=()=>JSON.parse(JSON.stringify(original));
function expectFailure(name,mutate){
 const data=clone();mutate(data);const errors=audit(data,reference);
 if(!errors.length)throw new Error('Mutation escaped QA: '+name);
 console.log('  ok caught '+name+' — '+errors[0]);
}
const clean=audit(original,reference);
if(clean.length)throw new Error('Approved reference failed: '+clean.join('; '));
console.log('  ok approved references pass');
const reordered=clone();reordered.pinkhotel_master.reverse();reordered.brownold_master_1.reverse();
const reorderErrors=audit(reordered,reference);
if(reorderErrors.length)throw new Error('Stable-ID reorder failed: '+reorderErrors.join('; '));
console.log('  ok source reorder preserves references');
expectFailure('Sunset Tides facade flip',d=>{d.pinkhotel_master.find(w=>w.id==='pinkhotel_master:win-000').shear=.5;});
expectFailure('brown-brick collective six-pixel drift',d=>{for(const n of Object.keys(d))if(n.startsWith('brownlight_master_')||n.startsWith('brownold_master_'))for(const s of d[n])s.x+=6;});
expectFailure('exact duplicate',d=>{d.office_building_3_master.push(JSON.parse(JSON.stringify(d.office_building_3_master[0])));});
expectFailure('opposite-shear near-duplicate',d=>{const s=JSON.parse(JSON.stringify(d.office_building_3_master[0]));s.shear=-s.shear;d.office_building_3_master.push(s);});
expectFailure('brownlight left-window width drift',d=>{d.brownlight_master_3[0].w+=8;});
expectFailure('single flipped-shear slot on correct facade',d=>{d.brownlight_master_3.find(w=>w.id==='brownlight_master_3:win-002').shear=.5;});
expectFailure('removed reference window',d=>{d.brownold_master_1.shift();});
console.log(`PASS mutation suite catches all ${7} known failure classes`);
