'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import styles from './tutorial.module.css';
type Practice={team_id:number;category_id:number;part_id:number;plate_id:number;mode:'onboarding'|'demo'};
type State={required?:boolean;step?:number;practice?:Practice|null;verify?:boolean;email?:string;uploaded?:boolean;arranged?:boolean;interactive?:boolean;placed?:boolean;camReady?:boolean};
const copy=[
 ['Your first part, inside AutoCAM','This is the real workspace. We loaded a practice workspace, the robot battery plate, and the material and tools you’ll use in this walkthrough.'],
 ['Your machine, material, and tools','Use the Machines, Materials, and Tools tabs to inspect the preset. Laguna IQ, AL 6061, and the AluminumIQ tool library are already linked for this part.'],
 ['Upload a STEP file','Choose “Load tutorial STEP” to fill this form, then click Upload. This saves a practice copy using the normal upload flow.'],
 ['Parts are grouped by stock','The AL 6061 category groups parts by nominal thickness. Click Next to open its plate workspace.'],
 ['Choose parts and quantities','Available Parts shows what is left to assign. We already placed one sample instance on the tutorial plate.'],
 ['Check the physical stock','Width, height, and true depth describe the stock you will load. This plate uses a 24 × 48 × 0.125 in sheet.'],
 ['Review the arrangement','Click View arrangement in the highlighted job row to inspect the layout and open its CAM settings.'],
 ['Choose tools and review CAM','The preset machine and all nine tools are selected. Click Start CAM to open the two-program result.'],
 ['Inspect and download the result','Click the CAM result in the highlighted job row. The review bundle contains the Fusion document and the two verified NC programs. Review and simulate before any cutting.'],
 ['You are ready to use AutoCAM','Finish to remove the temporary team. Next, create your own workspace—or cancel that step if a teammate is inviting you to theirs.'],
];
export default function Tutorial() {
 const path=usePathname();const router=useRouter();const [state,setState]=useState<State|null>(null);const [error,setError]=useState('');const[paused,setPaused]=useState(false);const [busy,setBusy]=useState(false);const[reviewed,setReviewed]=useState(false);
 const [rect,setRect]=useState<{left:number;top:number;width:number;height:number}|null>(null);const card=useRef<HTMLDivElement>(null);const target=useRef<Element|null>(null);const starting=useRef(false);
 useEffect(()=>{const gate=(event:Event)=>setPaused(!!(event as CustomEvent<boolean>).detail);window.addEventListener('autocam:demo-gate',gate);return()=>window.removeEventListener('autocam:demo-gate',gate);},[]);
 useEffect(()=>{const opened=()=>setReviewed(true);const failed=(event:Event)=>setError((event as CustomEvent<string>).detail);window.addEventListener('autocam:arrangement-opened',opened);window.addEventListener('autocam:tutorial-error',failed);return()=>{window.removeEventListener('autocam:arrangement-opened',opened);window.removeEventListener('autocam:tutorial-error',failed);};},[]);
 const activeRoute=path.startsWith('/dashboard')||path.startsWith('/pc/');
 const load=useCallback(async()=>{if(!activeRoute)return;const response=await fetch('/api/tutorial',{cache:'no-store'});if(response.ok)setState(await response.json());},[activeRoute]);
 useEffect(()=>{const refresh=()=>void load();window.addEventListener('autocam:tutorial-update',refresh);return()=>window.removeEventListener('autocam:tutorial-update',refresh);},[load]);
 async function action(body:object){const response=await fetch('/api/tutorial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw new Error(result.message??'Please try again.');return result;}
 useEffect(()=>{if(!activeRoute)return;const initial=setTimeout(()=>void load(),0);const timer=state?.required?setInterval(()=>void load(),2000):null;return()=>{clearTimeout(initial);if(timer)clearInterval(timer);};},[activeRoute,path,load,state?.required]);
 useEffect(()=>{
  if(!activeRoute||!state)return;
  if(state.verify){router.replace('/verify-email');return;}
  if(state.required&&!state.practice&&!starting.current&&!error){starting.current=true;action({action:'start',mode:'onboarding'}).then(result=>{window.location.replace(`/dashboard/plates?team=${result.practice.team_id}`);}).catch(e=>setError(e.message)).finally(()=>{starting.current=false;});}
 },[activeRoute,state,busy,error,router,load]);
 const practice=state?.practice;const step=state?.step??0;const visible=activeRoute&&state?.required&&practice&&!paused;
 const destinations=useMemo(()=>practice?[`/dashboard/plates?team=${practice.team_id}`,`/dashboard/settings/teams/${practice.team_id}?team=${practice.team_id}`,`/dashboard/upload?team=${practice.team_id}`,`/dashboard/plates?team=${practice.team_id}`,...Array(5).fill(`/pc/${practice.category_id}/${practice.team_id}`),`/pc/${practice.category_id}/${practice.team_id}`]:[],[practice]);
 useEffect(()=>{if(visible&&destinations[step]&&path!==destinations[step].split('?')[0])router.push(destinations[step]);},[visible,step,path,router,destinations]);
 useEffect(()=>{
  if(!visible)return;
  const selectors=['[data-tour="main"]','[data-tour="fusion-inputs"]','[data-tour="upload-form"]','[data-tour="main"]',state.interactive?'#mt-placement':'#mt-parts','#mt-plates',state.arranged?'[data-tour="arrangement-result"][data-plate-id="'+practice.plate_id+'"]':'[data-tour="arrange-action"][data-plate-id="'+practice.plate_id+'"]','#mt-arrange','[data-tour="cam-result"][data-plate-id="'+practice.plate_id+'"]','#mt-arrange'];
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
 },[visible,step,path,state?.interactive,state?.arranged,practice?.plate_id]);
 useEffect(()=>{if(visible)card.current?.focus();},[visible,step]);
 useEffect(()=>{
  if(!visible)return;
  function trap(e:KeyboardEvent){if(e.key!=='Tab')return;const controls=[...(target.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input,select,a[href]')??[]),...(card.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href]')??[])].filter(e=>e.getClientRects().length>0);if(!controls.length)return;const current=controls.indexOf(document.activeElement as HTMLElement);if(e.shiftKey&&current<=0){e.preventDefault();controls.at(-1)?.focus();}else if(!e.shiftKey&&(current===-1||current===controls.length-1)){e.preventDefault();controls[0].focus();}}
  document.addEventListener('keydown',trap);return()=>document.removeEventListener('keydown',trap);
 },[visible]);
 async function next(back=false){setBusy(true);setError('');try{if(step===9&&!back){const result=await action({action:'finish'});setState({...state,required:false});router.replace(result.mode==='demo'?`/dashboard/upload?team=${practice!.team_id}`:'/welcome');}else{await action({action:'step',step:step+(back?-1:1)});await load();}}catch(e){setError(e instanceof Error?e.message:'Please retry.');}finally{setBusy(false);}}
 if(!activeRoute)return null;
 if(!visible&&state?.required&&error)return <div className={styles.card} role="alert"><h2>Could not prepare your tutorial</h2><p>{error}</p><button onClick={()=>setError('')}>Try again</button></div>;
 if(!visible)return null;
 const allowed=(step!==2||state.uploaded)&&(step!==4||!state.interactive||state.placed)&&(step!==6||(state.arranged&&(!state.interactive||reviewed)))&&(step!==7||state.camReady);
 const uploadComplete=step===2&&!!state.uploaded;
 const interactiveCopy=state.interactive?({0:['Your first part, inside AutoCAM','Start with one upload. Then place it on a plate, add the robot sample parts, and step through arrangement and CAM.'],4:['Drag your part onto the plate',state.placed?'Your part is placed. We added the robot gusset and mounting rail automatically. Click Next to check the stock.':'Drag your uploaded part from Unassigned onto the empty plate on the right. You can also use its Move to plate menu. We’ll add the other two sample parts after you place yours.'],6:[state.arranged?'Open your arrangement':'Arrange the three parts',state.arranged?'Click View arrangement in the highlighted job row to see the layout and open the CAM settings.':'Click the yellow Arrange button on your plate. Wait for the job to finish; then View arrangement will appear below it.'],7:['Choose tools and start CAM',state.camReady?'CAM is complete. Click Next to open your result.':'Review the machine and selected tools, then click Start CAM at the bottom of the window. The result will open after a short preparation step.'],8:['Open the CAM result','Click the CAM result in the highlighted job row. Inspect the preview, then download the review bundle.']} as Record<number,string[]>)[step]:null;
 const body=interactiveCopy?.[1]??(uploadComplete?'Your practice part is saved. You don’t need to upload it again. Click Next to continue.':practice.mode==='demo'&&step===7?'Inspect the preset tools, then close this window and click the completed CAM tile to review the result.':practice.mode==='demo'&&step===9?'Finish the tour to keep this workspace and upload your own STEP files.':copy[step][1]);
 return <>
  {rect&&<><div className={styles.shade} style={{left:0,top:0,width:'100vw',height:rect.top}}/><div className={styles.shade} style={{left:0,top:rect.top,width:rect.left,height:rect.height}}/><div className={styles.shade} style={{left:rect.left+rect.width,top:rect.top,right:0,height:rect.height}}/><div className={styles.shade} style={{left:0,top:rect.top+rect.height,right:0,bottom:0}}/><div className={styles.spotlight} style={rect}/></>}
  <div className={`${styles.card} ${step===1||step>=6||(rect&&rect.left>window.innerWidth/2-100)?styles.cardLeft:""}`} role="dialog" aria-modal="false" aria-labelledby="tour-title" tabIndex={-1} ref={card}>
   <p className={styles.progress}>STEP {step+1} OF 10</p><h2 id="tour-title">{interactiveCopy?.[0]??(uploadComplete?'Upload complete':step===6?'Open the arrangement':copy[step][0])}</h2>{uploadComplete&&<p className={styles.complete} role="status">✓ STEP file uploaded</p>}<p>{body}</p>{!allowed&&<p className={styles.wait}>Complete the highlighted action to continue.</p>}{step===4&&state.interactive&&state.placed&&<p role="status" className={styles.complete}>✓ All three parts placed</p>}{error&&<p role="alert" className={styles.error}>{error}</p>}
   <div className={styles.controls}><button disabled={busy||step===0} onClick={()=>void next(true)}>Back</button><button disabled={busy||!allowed} onClick={()=>void next()}>{busy?'Saving…':step===9?'Finish tutorial':'Next →'}</button></div>
  </div>
 </>;
}
