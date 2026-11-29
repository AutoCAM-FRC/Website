'use client';
import Script from 'next/script';
import { useEffect,useRef,useState } from 'react';
type Widget={render:(node:HTMLElement,options:Record<string,unknown>)=>string;remove:(id:string)=>void};
declare global {interface Window {turnstile?:Widget}}
export default function Turnstile({siteKey,action,onToken}:{siteKey:string;action:'demo-start'|'demo-live';onToken:(token:string)=>void}){
 const node=useRef<HTMLDivElement>(null);const[loaded,setLoaded]=useState(false);const[attempt,setAttempt]=useState(0);const[failed,setFailed]=useState(false);
 useEffect(()=>{
  if(!loaded||!node.current||!window.turnstile)return;
  const widget=window.turnstile;const id=widget.render(node.current,{sitekey:siteKey,action,theme:'dark',callback:(token:string)=>{setFailed(false);onToken(token);},'expired-callback':()=>onToken(''),'error-callback':()=>{onToken('');setFailed(true);}});
  return()=>{widget.remove(id);};
 },[loaded,siteKey,action,onToken,attempt]);
 return <><Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={()=>setLoaded(true)} onError={()=>setFailed(true)}/><div ref={node}/>{failed&&<p role="alert">The bot check could not load. <button onClick={()=>{setFailed(false);setAttempt(n=>n+1);}}>Try again</button></p>}</>;
}
