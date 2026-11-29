'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Turnstile from '@/components/DemoAccess/Turnstile';
import styles from './entry.module.css';

export default function Demo() {
 const [config, setConfig] = useState<{siteKey?: string | null} | null>(null);
 const [error, setError] = useState('');
 const [busy, setBusy] = useState(false);
 const [attempt, setAttempt] = useState(0);
 const opening = useRef(false);

 const open = useCallback(async (token: string) => {
  if (!token || opening.current) return;
  opening.current = true;
  setBusy(true);
  setError('');
  try {
   const response = await fetch('/api/demo/session', {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({token}),
   });
   const result = await response.json();
   if (!response.ok) throw new Error(result.message ?? 'Could not open the demo.');
   window.location.replace(`/dashboard/plates?team=${result.practice.team_id}`);
  } catch (cause) {
   setError(cause instanceof Error ? cause.message : 'Could not open the demo.');
   setBusy(false);
   opening.current = false;
  }
 }, []);
 const onToken = useCallback((token: string) => { void open(token); }, [open]);

 useEffect(() => {
  let active = true;
  async function start() {
   const response = await fetch('/api/demo/access', {cache: 'no-store'});
   if (!response.ok) throw new Error('Could not open the demo. Please retry.');
   const state = await response.json();
   if (!active) return;
   if (state.signedIn || state.guest) {
    const setup = await fetch('/api/tutorial', {
     method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({action: 'start', mode: 'demo'}),
    });
    const result = await setup.json();
    if (!active) return;
    if (setup.status === 403) { window.location.replace('/verify-email?next=demo'); return; }
    if (!setup.ok) throw new Error(result.message ?? 'Demo setup failed.');
    window.location.replace(`/dashboard/plates?team=${result.practice.team_id}`);
    return;
   }
   if (!state.siteKey) throw new Error('Guest access is temporarily unavailable. Please try again shortly.');
   setConfig(state);
  }
  void start().catch(cause => { if (active) setError(cause.message); });
  return () => { active = false; };
 }, []);

 return <main className={styles.entry}>
  <section className={styles.dialog} role="dialog" aria-modal="true" aria-label="Human verification" aria-busy={busy}>
   {error ? <div className={styles.error}>
    <p role="alert">{error}</p>
    <button onClick={() => {
     if (!config) { window.location.reload(); return; }
     setError(''); setAttempt(value => value + 1);
    }}>Try again</button>
   </div> : config && !busy ? <Turnstile key={attempt} siteKey={config.siteKey!} action="demo-start" onToken={onToken}/> :
    <span className={styles.spinner} role="status" aria-label="Opening demo"/>}
  </section>
 </main>;
}
