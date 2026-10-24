'use client';
import { useCallback,useEffect,useState } from 'react';
import Link from 'next/link';
import Turnstile from '@/components/DemoAccess/Turnstile';
import styles from './demo.module.css';
export default function Demo(){
 const[config,setConfig]=useState<{siteKey?:string|null}|null>(null);const[error,setError]=useState('');const[busy,setBusy]=useState(false);const[token,setToken]=useState('');const[attempt,setAttempt]=useState(0);const onToken=useCallback((value:string)=>setToken(value),[]);
 useEffect(()=>{let active=true;async function start(){
  const r=await fetch('/api/demo/access',{cache:'no-store'});if(!r.ok)throw new Error('Could not open the demo. Please retry.');const state=await r.json();if(!active)return;
  if(state.signedIn||state.guest){const response=await fetch('/api/tutorial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'start',mode:'demo'})});const result=await response.json();if(response.status===403){window.location.replace('/verify-email?next=demo');return;}if(!response.ok)throw new Error(result.message??'Demo setup failed.');window.location.replace(`/dashboard/plates?team=${result.practice.team_id}`);return;}
  setConfig(state);
 }void start().catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[]);
 async function open(){setBusy(true);setError('');try{const r=await fetch('/api/demo/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});const result=await r.json();if(!r.ok)throw new Error(result.message);window.location.replace(`/dashboard/plates?team=${result.practice.team_id}`);}catch(e){setError(e instanceof Error?e.message:'Could not open the demo.');setToken('');setAttempt(n=>n+1);setBusy(false);}}
 return <main className={`${styles.page} ${styles.setup}`}><Link href="/">AutoCAM</Link><h1>Try AutoCAM</h1><p>A workspace with a robot part, material, machine, and tools is ready for you. No signup or email confirmation needed.</p>{config?.siteKey?<section className={styles.panel}><Turnstile key={attempt} siteKey={config.siteKey} action="demo-start" onToken={onToken}/><button className={styles.primary} disabled={!token||busy} onClick={()=>void open()}>{busy?'Preparing your workspace…':'Open demo →'}</button><p className={styles.note}>Guest workspaces last 24 hours. You can upload your own STEP files and try Fusion with a small daily allowance.</p></section>:<p role="status">{config?'Guest access is temporarily unavailable. Please try again shortly.':'Opening the demo…'}</p>}{error&&<p role="alert">{error}</p>}<Link href="/login?demo=1">Already have an account? Sign in →</Link></main>;
}
