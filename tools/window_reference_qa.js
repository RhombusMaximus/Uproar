'use strict';
// Targeted, independently stored reference checks plus geometry-level duplicate
// detection. This does not claim full-corpus image-backed alignment approval.
module.exports=function auditWindowSlots(data,reference){
 const errors=[];
 for(const ref of reference.slots){
  const slot=(data[ref.asset]||[]).find(s=>s.id===ref.id);
  if(!slot){errors.push(`${ref.asset} ${ref.id} missing reference window`);continue;}
  for(const key of ['x','y','w','h','shear'])if(ref[key]!==undefined&&slot[key]!==ref[key])errors.push(`${ref.asset} ${ref.id} ${key}: ${slot[key]} != ${ref[key]}`);
 }
 for(const [asset,slots] of Object.entries(data)){
  for(let i=0;i<slots.length;i++)for(let j=i+1;j<slots.length;j++){
   const a=slots[i],b=slots[j];
   const ix=Math.max(0,Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x));
   const iy=Math.max(0,Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y));
   const overlap=ix*iy/Math.min(a.w*a.h,b.w*b.h);
   if(overlap>.75)errors.push(`${asset}[${i},${j}] duplicate overlap ${overlap.toFixed(2)}`);
  }
 }
 return errors;
};
