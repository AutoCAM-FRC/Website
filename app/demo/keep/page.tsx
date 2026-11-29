'use client';
import { useEffect,useState } from 'react';
import Link from 'next/link';
import styles from '../demo.module.css';
export default function KeepDemo(){
 const[message,setMessage]=useState('Checking your account…');const[needsAccount,setNeedsAccount]=useState(false);
 useEffect(()=>{let active=true;void(async()=>{const r=await fetch('/api/demo/claim',{method:'POST'});const body=await r.json();if(!active)return;if(r.ok){window.location.replace(`/dashboard/plates?team=${body.team_id}`);return;}if(r.status===401){setNeedsAccount(true);setMessage('Create an account or sign in to keep your parts, settings, and results. Your guest workspace stays available until its expiry.');}else if(r.status===403)window.location.replace('/verify-email?next=keep-demo');else setMessage(body.message??'Could not keep this workspace.');})().catch(()=>setMessage('Could not reach AutoCAM. Please retry.'));return()=>{active=false;};},[]);
 return <main className={`${styles.page} ${styles.setup}`}><h1>Keep your workspace</h1><p role="status">{message}</p>{needsAccount&&<nav><Link className={styles.primary} href="/signup?keepDemo=1">Create account</Link><Link href="/login?keepDemo=1">Sign in</Link></nav>}<Link href="/dashboard">Back to workspace →</Link></main>;
}
