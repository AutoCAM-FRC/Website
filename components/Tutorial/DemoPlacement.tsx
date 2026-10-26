'use client';
import { useEffect, useRef, useState } from 'react';
import { useMaterialEvents } from '@/app/pc/[id]/[teamid]/materialEvents';

type Tour={required?:boolean;interactive?:boolean;step?:number;placed?:boolean;practice?:{part_id:number;plate_id:number;category_id:number}};
export default function DemoPlacement({categoryId}:{categoryId:number}) {
 const {parts,partsToPlates,setPartsToPlates,unassignedParts,setUnassignedParts}=useMaterialEvents();
 const [tour,setTour]=useState<Tour|null>(null);
 const shouldPoll=tour===null||!!(tour.required&&tour.interactive);
 const primed=useRef<number|null>(null);const completing=useRef(false);
 useEffect(()=>{let active=true;const refresh=async()=>{const response=await fetch('/api/tutorial',{cache:'no-store'});if(response.ok&&active)setTour(await response.json());};void refresh();const timer=shouldPoll?setInterval(()=>void refresh(),2000):null;window.addEventListener('autocam:tutorial-update',refresh);return()=>{active=false;if(timer)clearInterval(timer);window.removeEventListener('autocam:tutorial-update',refresh);};},[shouldPoll]);
 useEffect(()=>{
  if(!tour?.required||!tour.interactive||tour.step!==4||tour.practice?.category_id!==categoryId||tour.placed)return;
  const practice=tour.practice;
  const uploaded=parts.find(part=>part.id!==practice.part_id&&part.ticket!=='TUTORIAL-EXTRA'&&(part.quantity>0||(partsToPlates[practice.plate_id]??[]).some(row=>row.partId===part.id)));
  if(!uploaded)return;
  const assigned=partsToPlates[practice.plate_id]??[];
  if(!assigned.some(row=>row.partId===uploaded.id&&row.quantity>0)){
   if(primed.current!==uploaded.id){primed.current=uploaded.id;setUnassignedParts(previous=>({...previous,[uploaded.id]:Math.max(previous[uploaded.id]??0,1)}));}
   return;
  }
  if(completing.current)return;
  const extras=parts.filter(part=>part.ticket==='TUTORIAL-EXTRA');
  if(extras.length!==2)return;
  completing.current=true;
  const desired=[...assigned];for(const part of extras)if(!desired.some(row=>row.partId===part.id))desired.push({partId:part.id,quantity:1});
  void(async()=>{
   const response=await fetch(`/api/pc/${categoryId}/assignments`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({plate_id:practice.plate_id,assignments:desired.map(row=>({part_id:row.partId,quantity:row.quantity}))})});
   if(!response.ok)throw new Error((await response.json()).message??'Could not add the sample parts.');
   setPartsToPlates(previous=>({...previous,[practice.plate_id]:desired}));
   setUnassignedParts(previous=>{const next={...previous};for(const part of extras)next[part.id]=0;return next;});
   window.dispatchEvent(new Event('autocam:tutorial-update'));
  })().catch(error=>{window.dispatchEvent(new CustomEvent('autocam:tutorial-error',{detail:error.message}));completing.current=false;});
 },[tour,parts,partsToPlates,unassignedParts,categoryId,setPartsToPlates,setUnassignedParts]);
 return null;
}
