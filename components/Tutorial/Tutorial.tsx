'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import styles from './tutorial.module.css';
type Practice={team_id:number;category_id:number;part_id:number;plate_id:number;mode:'onboarding'|'demo'};
type State={required?:boolean;step?:number;practice?:Practice|null;verify?:boolean;email?:string;uploaded?:boolean;arranged?:boolean;camReady?:boolean};
const copy=[
 ['Your first part, inside AutoCAM','This is the real workspace. We loaded a temporary team, the robot battery plate, and the same material and tools used for the demo.'],
 ['Your machine, material, and tools','AL 6061, Laguna IQ, and AluminumIQ are already linked. In your own workspace, these settings describe your actual shop.'],
 ['Upload a STEP file','Choose “Load tutorial STEP” to fill this form, then click Upload. This saves a practice copy using the normal upload flow.'],
 ['Parts are grouped by stock','The AL 6061 category groups parts by nominal thickness. Click Next to open its plate workspace.'],
 ['Choose parts and quantities','Available Parts shows what is left to assign. We already placed one sample instance on the tutorial plate.'],
 ['Check the physical stock','Width, height, and true depth describe the stock you will load. The saved example uses a 24 × 48 × 0.125 in sheet.'],
 ['Open the saved arrangement','Click the completed Arrange tile on the tutorial plate. New-user onboarding loads its saved result immediately; it never sends work to Fusion.'],
 ['Choose tools and review CAM','The preset machine and all nine tools are selected. Click Start CAM to load the saved two-program result. Onboarding does not start Fusion.'],
 ['Inspect and download the result','Click the completed CAM tile. The review bundle contains the Fusion document and the two verified NC programs. Review and simulate before any cutting.'],
 ['You are ready to use AutoCAM','Finish to remove the temporary team. Next, create your own workspace—or cancel that step if a teammate is inviting you to theirs.'],
];
export default function Tutorial() {
 const path=usePathname();const router=useRouter();const [state,setState]=useState<State|null>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false);
 const [rect,setRect]=useState<{left:number;top:number;width:number;height:number}|null>(null);const card=useRef<HTMLDivElement>(null);const target=useRef<Element|null>(null);const starting=useRef(false);
 const activeRoute=path.startsWith('/dashboard')||path.startsWith('/pc/');
 const load=useCallback(async()=>{if(!activeRoute)return;const response=await fetch('/api/tutorial',{cache:'no-store'});if(response.ok)setState(await response.json());},[activeRoute]);
 async function action(body:object){const response=await fetch('/api/tutorial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw new Error(result.message??'Please try again.');return result;}
 useEffect(()=>{if(!activeRoute)return;const initial=setTimeout(()=>void load(),0);const timer=setInterval(()=>void load(),2000);return()=>{clearTimeout(initial);clearInterval(timer);};},[activeRoute,path,load]);
 useEffect(()=>{
  if(!activeRoute||!state)return;
  if(state.verify){router.replace('/verify-email');return;}
  if(state.required&&!state.practice&&!starting.current&&!error){starting.current=true;action({action:'start',mode:'onboarding'}).then(result=>{window.location.replace(`/dashboard/plates?team=${result.practice.team_id}`);}).catch(e=>setError(e.message)).finally(()=>{starting.current=false;});}
 },[activeRoute,state,busy,error,router,load]);
 const practice=state?.practice;const step=state?.step??0;const visible=activeRoute&&state?.required&&practice;
 const destinations=useMemo(()=>practice?[`/dashboard/plates?team=${practice.team_id}`,`/dashboard/settings/teams/${practice.team_id}?team=${practice.team_id}`,`/dashboard/upload?team=${practice.team_id}`,`/dashboard/plates?team=${practice.team_id}`,...Array(5).fill(`/pc/${practice.category_id}/${practice.team_id}`),`/pc/${practice.category_id}/${practice.team_id}`]:[],[practice]);
 useEffect(()=>{if(visible&&destinations[step]&&path!==destinations[step].split('?')[0])router.push(destinations[step]);},[visible,step,path,router,destinations]);
 useEffect(()=>{
  if(!visible)return;
  const selectors=['[data-tour="main"]','[data-tour="main"]','[data-tour="upload-form"]','[data-tour="main"]','#mt-parts','#mt-plates','#mt-arrange','#mt-arrange','#mt-arrange','#mt-arrange'];
  function measure(){
   const modal=document.querySelector('[data-tour-modal="true"]');
   const node=(step>=6&&modal)||document.querySelector(selectors[step])||document.querySelector('main');target.current=node;
   if(!node)return;let r=node.getBoundingClientRect();
   if(r.bottom<48||r.top>window.innerHeight-100){node.scrollIntoView({block:'center',behavior:'instant'});r=node.getBoundingClientRect();}
   const next={left:Math.max(8,Math.min(r.left-6,window.innerWidth-24)),top:Math.max(8,Math.min(r.top-6,window.innerHeight-24)),width:Math.min(r.width+12,window.innerWidth-16),height:Math.min(r.bottom+6,window.innerHeight-8)-Math.max(8,r.top-6)};
   next.width=Math.min(next.width,window.innerWidth-next.left-8);next.height=Math.min(next.height,window.innerHeight-next.top-8);
   setRect(old=>JSON.stringify(old)===JSON.stringify(next)?old:next);
  }
  const timer=setInterval(measure,200);measure();window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);
  return()=>{clearInterval(timer);window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);};
 },[visible,step,path]);
 useEffect(()=>{if(visible)card.current?.focus();},[visible,step]);
 useEffect(()=>{
  if(!visible)return;
  function trap(e:KeyboardEvent){if(e.key!=='Tab')return;const controls=[...(target.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,a[href]')??[]),...(card.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')??[])].filter(e=>e.getClientRects().length>0);if(!controls.length)return;const current=controls.indexOf(document.activeElement as HTMLElement);if(e.shiftKey&&current<=0){e.preventDefault();controls.at(-1)?.focus();}else if(!e.shiftKey&&(current===-1||current===controls.length-1)){e.preventDefault();controls[0].focus();}}
  document.addEventListener('keydown',trap);return()=>document.removeEventListener('keydown',trap);
 },[visible]);
 async function next(back=false){setBusy(true);setError('');try{if(step===9&&!back){const result=await action({action:'finish'});setState({...state,required:false});router.replace(result.mode==='demo'?`/dashboard/upload?team=${practice!.team_id}`:'/welcome');}else{await action({action:'step',step:step+(back?-1:1)});await load();}}catch(e){setError(e instanceof Error?e.message:'Please retry.');}finally{setBusy(false);}}
 if(!activeRoute)return null;
 if(!visible&&state?.required&&error)return <div className={styles.card} role="alert"><h2>Could not prepare your tutorial</h2><p>{error}</p><button onClick={()=>setError('')}>Try again</button></div>;
 if(!visible)return practice?.mode==='demo'?<div className={styles.badge}>Live demo workspace · real Fusion jobs <Link href="/demo">Restart tour</Link></div>:null;
 const allowed=(step!==2||state.uploaded)&&(step!==6||state.arranged)&&(step!==7||state.camReady);
 const body=practice.mode==='demo'&&step===7?'Inspect the preset tools, then close this window and click the completed CAM tile to view the saved example. After this tour, new CAM jobs run on real Fusion.':practice.mode==='demo'&&step===6?'Click the completed Arrange tile to inspect the saved example. After the tour, new arrangements and custom-part jobs use real Fusion.':practice.mode==='demo'&&step===9?'Finish the tour to keep this demo workspace and upload your own STEP files. Custom parts run through the real Fusion server.':copy[step][1];
 return <>
  <div className={styles.badge}>{practice.mode==='onboarding'?'Tutorial · saved example · no Fusion jobs':'Live demo · saved sample + real custom-part jobs'}</div>
  {rect&&<><div className={styles.shade} style={{left:0,top:0,width:'100vw',height:rect.top}}/><div className={styles.shade} style={{left:0,top:rect.top,width:rect.left,height:rect.height}}/><div className={styles.shade} style={{left:rect.left+rect.width,top:rect.top,right:0,height:rect.height}}/><div className={styles.shade} style={{left:0,top:rect.top+rect.height,right:0,bottom:0}}/><div className={styles.spotlight} style={rect}/></>}
  <div className={`${styles.card} ${step>=6||(rect&&rect.left>window.innerWidth/2-100)?styles.cardLeft:""}`} role="dialog" aria-modal="false" aria-labelledby="tour-title" tabIndex={-1} ref={card}>
   <p className={styles.progress}>STEP {step+1} OF 10</p><h2 id="tour-title">{copy[step][0]}</h2><p>{body}</p>{!allowed&&<p className={styles.wait}>Complete the highlighted action to continue.</p>}{error&&<p role="alert" className={styles.error}>{error}</p>}
   <div className={styles.controls}><button disabled={busy||step===0} onClick={()=>void next(true)}>Back</button><button disabled={busy||!allowed} onClick={()=>void next()}>{busy?'Saving…':step===9?'Finish tutorial':'Next →'}</button></div>
  </div>
 </>;
}
