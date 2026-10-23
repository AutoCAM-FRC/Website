'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import styles from '../demo.module.css';
type Account = { workspace?: { id: number } | null; emailVerified?: boolean };
export default function Setup() {
  const [account, setAccount] = useState<Account | null>(null);
  const [status, setStatus] = useState('Checking sign-in…');
  const [name, setName] = useState('My CNC machine');
  const [post, setPost] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch('/api/demo/workspace', { cache: 'no-store' }).then(async res => {
      if (cancelled) return;
      if (res.status === 401) { setStatus('Sign in to upload your own parts.'); return; }
      if (!res.ok) throw new Error();
      setAccount(await res.json()); setStatus('');
    }).catch(() => { if (!cancelled) setStatus('Could not check your session. Reload this page to try again.'); });
    return () => { cancelled = true; };
  }, []);
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!post || busy) return;
    setBusy(true); setStatus('Creating your workspace…');
    try {
      const body = new FormData(); body.set('name', name); body.set('post', post);
      const response = await fetch('/api/demo/workspace', { method: 'POST', body });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Setup did not finish. Please retry.');
      setAccount(current => ({ ...current, workspace: { id: result.id } }));
      setStatus('Your workspace is ready. Next, connect Fusion and upload a part.');
    } catch (error) { setStatus(error instanceof Error ? error.message : 'Setup failed. Please retry.'); }
    finally { setBusy(false); }
  }
  return <main className={`${styles.page} ${styles.setup}`}>
    <Link href="/demo">← Back to the guided demo</Link><p className={styles.eyebrow} style={{ marginTop: 32 }}>TRY YOUR OWN PARTS</p><h1>Your STEP. Your workspace.</h1><p>The walkthrough uses saved Fusion results. For a new part, AutoCAM needs your account, a compatible machine post, and a connected Fusion runner.</p>
    <section className={styles.panel}><h2>Already have a working setup?</h2><p>Upload into your existing team and use its materials, tools, machine, and runner.</p><Link className={styles.primary} href="/dashboard/upload">Open real upload →</Link></section>
    <section className={styles.panel}><h2>Start with the example presets</h2><p>Create a separate workspace in your account with AL 6061, a 0.125 in plate category, and all nine AluminumIQ tools linked to your machine. Your other teams stay as they are.</p><p className={styles.note}>The example machine’s licensed Laguna post is kept private. Supply a trusted .cps post for your own machine. Review the example tool dimensions and cutting presets before using them.</p>
      <p role="status" aria-live="polite">{status}</p>
      {!account ? <nav><Link href="/login?demo=1">Sign in to continue →</Link><Link href="/signup">Create an account</Link></nav>
      : account.workspace ? <><div className={styles.ready}>✓ Your demo workspace is ready.</div><ol><li><Link href={`/dashboard/settings/teams/${account.workspace.id}?team=${account.workspace.id}`}>Open workspace settings</Link> and connect the Fusion runner in Fusion Server. A new workspace has no runner credentials until you add your own.</li><li>Review your machine post and the example tooling. Tube capability is off by default; enable it only after checking your machine and fixtures.</li><li><Link href={`/dashboard/upload?team=${account.workspace.id}`}>Upload your own STEP file</Link>, select its correct material and stock, arrange it, and request CAM.</li></ol><Link className={styles.primary} href={`/dashboard/upload?team=${account.workspace.id}`}>Upload my STEP →</Link></>
      : !account.emailVerified ? <p className={styles.errors}>Verify your email using the account verification email, then reload this page.</p>
      : <form onSubmit={create}><label>Machine name<input value={name} onChange={e => setName(e.target.value)} maxLength={80} required /></label><label>Your machine post (.cps, up to 1 MB)<input type="file" accept=".cps" required onChange={e => setPost(e.target.files?.[0] ?? null)} /></label><button className={styles.primary} type="submit" disabled={busy || !post}>{busy ? 'Creating workspace…' : 'Create my demo workspace'}</button></form>}
    </section><section className={styles.panel}><h2>Need a test part?</h2><p>Download an example and upload it through the same workflow as your own part.</p><nav><a href="/demo-assets/battery-plate.step" download>Battery plate STEP ↓</a><a href="/demo-assets/front-chassis-tube.step" download>Chassis tube STEP ↓</a></nav></section>
  </main>;
}
