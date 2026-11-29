'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import styles from './tutorial.module.css';
import { useMaterialEvents } from '@/app/pc/[id]/[teamid]/materialEvents';

type Tour={required?:boolean;interactive?:boolean;step?:number;placed?:boolean;practice?:{part_id:number;plate_id:number;category_id:number}};
export default function DemoPlacement({categoryId}:{categoryId:number}) {
 const {parts,partsToPlates,setPartsToPlates,unassignedParts,setUnassignedParts}=useMaterialEvents();
 const [gesture,setGesture]=useState<{x:number;y:number;dx:number;dy:number;name:string}|null>(null);
 const [dragging,setDragging]=useState(false);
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
 useEffect(()=>{
  if(!tour?.required||!tour.interactive||tour.step!==4||tour.placed||tour.practice?.category_id!==categoryId)return;
  const measure=()=>{
   const part=parts.find(part=>part.id!==tour.practice!.part_id&&part.ticket!=='TUTORIAL-EXTRA'&&(unassignedParts[part.id]??0)>0);
   const source=part&&document.querySelector(`[data-tour-part="${part.id}"]`);
   const destination=document.querySelector(`[data-tour="plate-drop"][data-plate-id="${tour.practice!.plate_id}"]`);
   if(!source||!destination)return;
   const a=source.getBoundingClientRect(),b=destination.getBoundingClientRect();
   setGesture({x:a.left,y:a.top,dx:b.left+b.width/2-a.left-80,dy:b.top+Math.min(b.height/2,80)-a.top,name:part!.name});
  };
  const start=()=>setDragging(true);const stop=()=>setDragging(false);
  measure();const timer=setInterval(measure,500);
  document.addEventListener('dragstart',start);document.addEventListener('dragend',stop);
  return()=>{clearInterval(timer);document.removeEventListener('dragstart',start);document.removeEventListener('dragend',stop);};
 },[tour,parts,unassignedParts,categoryId]);
 if(!gesture||dragging||!tour?.required||tour.step!==4||tour.placed)return null;
 return <div aria-hidden="true" className={styles.dragGhost} style={{left:gesture.x,top:gesture.y,'--drag-x':`${gesture.dx}px`,'--drag-y':`${gesture.dy}px`} as CSSProperties}><span>{gesture.name}</span><span className={styles.dragCursor}>↖</span></div>;
}
